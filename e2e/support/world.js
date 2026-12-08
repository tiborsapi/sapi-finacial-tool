const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const path = require('node:path');
const { promisify } = require('node:util');
const {
  setWorldConstructor,
  setDefaultTimeout,
  Before,
  After,
  AfterAll,
} = require('@cucumber/cucumber');
const { chromium, expect } = require('@playwright/test');
const { Client } = require('pg');

const execFileAsync = promisify(execFile);
const repositoryRoot = path.resolve(__dirname, '..', '..');
let browser;

async function dockerAvailable() {
  try {
    await execFileAsync('docker', ['--version'], { windowsHide: true, timeout: 5_000 });
    return true;
  } catch (error) {
    return false;
  }
}

setDefaultTimeout(30_000);

class FinanceWorld {
  constructor() {
    this.baseUrl = process.env.E2E_BASE_URL || 'http://localhost:8081';
    this.jaegerUrl = process.env.E2E_JAEGER_URL || 'http://localhost:16686';
    this.databaseUrl =
      process.env.E2E_DATABASE_URL ||
      'postgres://finance:finance_dev_password@localhost:5433/finance_db';
    this.sourcePrefix = `bdd-${randomUUID()}`;
    // Invoice numbers are at most 50 characters, so they get a shorter unique prefix.
    this.invoicePrefix = `invbdd-e2e-${randomUUID().slice(0, 8)}`;
    this.incomeIds = new Map();
    this.incomeAmounts = new Map();
    this.invoiceIds = new Map();
    this.saveTraceIds = new Map();
  }

  sourceFor(alias) {
    return `${this.sourcePrefix}-${alias}`;
  }

  invoiceNumberFor(alias) {
    return `${this.invoicePrefix}-${alias}`;
  }

  async findInvoice(alias) {
    const result = await this.database.query(
      `SELECT id, invoice_number, direction, partner_name, amount_cents, status,
              paid_on::text AS paid_on, income_id
       FROM invoices WHERE invoice_number = $1`,
      [this.invoiceNumberFor(alias)],
    );
    return result.rows[0];
  }

  async findIncome(alias) {
    const result = await this.database.query(
      'SELECT id, amount_cents, source, category, description, received_on FROM incomes WHERE source = $1',
      [this.sourceFor(alias)],
    );
    return result.rows[0];
  }

  /** The trace from Jaeger's query API, or undefined while it is not stored yet. */
  async findTrace(traceId) {
    const response = await fetch(`${this.jaegerUrl}/api/traces/${traceId}`);
    if (response.status === 404) return undefined;
    expect(response.status, `Jaeger answered ${response.status} for trace ${traceId}`).toBe(200);
    const { data } = await response.json();
    return data[0];
  }

  async backendLogs() {
    if (!(await dockerAvailable())) return '';
    const { stdout, stderr } = await execFileAsync(
      'docker',
      ['compose', 'logs', '--no-color', '--since=20m', 'backend'],
      { cwd: repositoryRoot, timeout: 15_000, windowsHide: true },
    );
    return `${stdout}\n${stderr}`;
  }
}

setWorldConstructor(FinanceWorld);

Before(async function () {
  this.dockerAvailable = await dockerAvailable();
  if (!browser) browser = await chromium.launch({ headless: process.env.PWDEBUG !== '1' });
  const database = new Client({ connectionString: this.databaseUrl });
  await database.connect();
  await database.query('SELECT 1 FROM incomes LIMIT 0');
  await database.query('SELECT 1 FROM invoices LIMIT 0');
  this.database = database;
  this.context = await browser.newContext();
  this.page = await this.context.newPage();
});

After(async function () {
  let cleanupError;
  if (this.database) {
    try {
      await this.database.query('DELETE FROM invoices WHERE invoice_number LIKE $1', [
        `${this.invoicePrefix}-%`,
      ]);
      await this.database.query('DELETE FROM incomes WHERE source LIKE $1', [
        `${this.sourcePrefix}-%`,
      ]);
    } catch (error) {
      cleanupError = error;
    } finally {
      await this.database.end();
    }
  }
  if (this.context) await this.context.close();
  if (cleanupError) throw cleanupError;
});

AfterAll(async () => {
  if (browser) await browser.close();
});

module.exports = { expect };
