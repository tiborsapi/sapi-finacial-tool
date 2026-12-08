const { randomUUID } = require('node:crypto');
const {
  setWorldConstructor,
  setDefaultTimeout,
  Before,
  After,
} = require('@cucumber/cucumber');
const { Client } = require('pg');

const defaultDatabaseUrl = 'postgres://finance:finance_dev_password@localhost:5433/finance_db';

setDefaultTimeout(15_000);

class DatabaseWorld {
  constructor() {
    this.databaseUrl = process.env.DB_TEST_DATABASE_URL || defaultDatabaseUrl;
    this.sourcePrefix = `dbbdd-${randomUUID()}`;
    // Invoice numbers are at most 50 characters, so they get a shorter unique prefix.
    this.invoicePrefix = `invbdd-${randomUUID().slice(0, 8)}`;
    this.incomeIds = new Map();
    this.incomeData = new Map();
    this.invoiceIds = new Map();
    this.linkedIncomeIds = new Map();
  }

  sourceFor(alias) {
    return `${this.sourcePrefix}-${alias}`;
  }

  invoiceNumberFor(alias) {
    return `${this.invoicePrefix}-${alias}`;
  }
}

setWorldConstructor(DatabaseWorld);

Before(async function () {
  this.database = new Client({ connectionString: this.databaseUrl });
  try {
    await this.database.connect();
    await this.database.query('SELECT 1 FROM public.incomes LIMIT 0');
    await this.database.query('SELECT 1 FROM public.invoices LIMIT 0');
  } catch (error) {
    await this.database.end().catch(() => {});
    this.database = undefined;
    throw new Error(
      `Unable to access the migrated PostgreSQL tables. Check DB_TEST_DATABASE_URL and start the backend to apply migrations: ${error.message}`,
      { cause: error },
    );
  }
});

After(async function () {
  if (!this.database) return;

  let cleanupError;
  try {
    await this.database.query('DELETE FROM public.invoices WHERE LOWER(invoice_number) LIKE $1', [
      `${this.invoicePrefix}-%`,
    ]);
    await this.database.query('DELETE FROM public.incomes WHERE source LIKE $1', [
      `${this.sourcePrefix}-%`,
    ]);
    const remaining = await this.database.query(
      'SELECT COUNT(*)::int AS count FROM public.incomes WHERE source LIKE $1',
      [`${this.sourcePrefix}-%`],
    );
    if (remaining.rows[0].count !== 0) {
      throw new Error(`Database BDD cleanup left ${remaining.rows[0].count} test rows`);
    }
  } catch (error) {
    cleanupError = error;
  }
  try {
    await this.database.end();
  } catch (error) {
    cleanupError ??= error;
  }
  if (cleanupError) throw cleanupError;
});
