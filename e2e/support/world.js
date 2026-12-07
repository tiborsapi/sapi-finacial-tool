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

class IncomeWorld {
  constructor() {
    this.baseUrl = process.env.E2E_BASE_URL || 'http://localhost:8081';
    this.databaseUrl =
      process.env.E2E_DATABASE_URL ||
      'postgres://finance:finance_dev_password@localhost:5433/finance_db';
    this.sourcePrefix = `bdd-${randomUUID()}`;
    this.incomeIds = new Map();
    this.incomeAmounts = new Map();
    // Category summaries aggregate every income in a date range, so scenarios
    // that check them use a private far-future year to stay isolated from any
    // other data in the database.
    this.windowYear = 2100 + Math.floor(Math.random() * 800);
  }

  /** Replaces the YEAR placeholder of a feature file with this scenario's private year. */
  withYear(text) {
    return String(text).replaceAll('YEAR', String(this.windowYear));
  }

  async createIncomeThroughApi({ alias, amountCents, category, receivedOn }) {
    const response = await fetch(`${this.baseUrl}/api/incomes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount_cents: Number(amountCents),
        source: this.sourceFor(alias),
        category,
        description: null,
        received_on: this.withYear(receivedOn),
      }),
    });
    if (response.status !== 201) {
      throw new Error(`Creating ${alias} returned HTTP ${response.status}: ${await response.text()}`);
    }
    return response.json();
  }

  sourceFor(alias) {
    return `${this.sourcePrefix}-${alias}`;
  }

  async findIncome(alias) {
    const result = await this.database.query(
      'SELECT id, amount_cents, source, category, description, received_on FROM incomes WHERE source = $1',
      [this.sourceFor(alias)],
    );
    return result.rows[0];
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

setWorldConstructor(IncomeWorld);

Before(async function ({ pickle }) {
  this.dockerAvailable = await dockerAvailable();
  const database = new Client({ connectionString: this.databaseUrl });
  await database.connect();
  await database.query('SELECT 1 FROM incomes LIMIT 0');
  this.database = database;

  // API-level scenarios (tagged @api) talk to the backend directly and do not need a browser.
  if (pickle.tags.some((tag) => tag.name === '@api')) return;
  if (!browser) browser = await chromium.launch({ headless: process.env.PWDEBUG !== '1' });
  this.context = await browser.newContext();
  this.page = await this.context.newPage();
});

After(async function () {
  let cleanupError;
  if (this.database) {
    try {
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
