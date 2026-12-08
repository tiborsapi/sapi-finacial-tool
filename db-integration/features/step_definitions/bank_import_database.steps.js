const { Given, When, Then } = require('@cucumber/cucumber');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// Uses the {kind} parameter (income|expense → incomes|expenses) from records_database.steps.js.
// Every value written here starts with this.sourcePrefix, so the After hook can remove it.

const migrationPath =
  process.env.BANK_IMPORT_MIGRATION ||
  path.resolve(__dirname, '../../../backend/migrations/0003_bank_import.sql');

async function attempt(world, sql, params) {
  try {
    await world.database.query(sql, params);
    world.dbError = undefined;
  } catch (error) {
    world.dbError = error;
  }
}

function batchId(world, alias) {
  const id = world.batchIds.get(alias);
  assert.ok(id, `Unknown import batch "${alias}"`);
  return id;
}

async function insertBatch(world, alias) {
  const id = randomUUID();
  await world.database.query(
    `INSERT INTO import_batches (id, file_name, rows_read, imported, left_out, already_present,
       total_in_cents, total_out_cents, days_checked, days_mismatched)
     VALUES ($1, $2, 0, 0, 0, 0, 0, 0, 0, 0)`,
    [id, world.sourceFor(alias)],
  );
  world.batchIds.set(alias, id);
  return id;
}

function bankRow(world, table, { ref, batch, category = 'other' }) {
  return world.database.query(
    `INSERT INTO ${table} (id, amount_cents, source, category, received_on, currency, origin, bank_ref, bank_category, import_batch_id)
     VALUES (gen_random_uuid(), 1000, $1, 'Other', DATE '2026-01-05', 'RON', 'bt', $2, $3, $4)`,
    [world.sourceFor('bank-row'), ref, category, batch],
  );
}

When('I inspect the bank import schema', async function () {
  const columns = await this.database.query(
    `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'`,
  );
  this.schemaColumns = new Map();
  for (const row of columns.rows) {
    if (!this.schemaColumns.has(row.table_name)) this.schemaColumns.set(row.table_name, new Set());
    this.schemaColumns.get(row.table_name).add(row.column_name);
  }
  const indexes = await this.database.query(`SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`);
  this.schemaIndexes = new Set(indexes.rows.map((row) => row.indexname));
});

Then('the {string} table has the columns {string}', function (table, list) {
  const columns = this.schemaColumns.get(table);
  assert.ok(columns, `Expected the ${table} table to exist`);
  for (const column of list.split(',').map((c) => c.trim())) {
    assert.ok(columns.has(column), `Expected ${table}.${column} to exist`);
  }
});

Then('the {string} table has the indexes {string}', function (_table, list) {
  for (const index of list.split(',').map((i) => i.trim())) {
    assert.ok(this.schemaIndexes.has(index), `Expected the index ${index} to exist`);
  }
});

When('I insert a typed {kind} without currency or origin', async function (table) {
  const result = await this.database.query(
    `INSERT INTO ${table} (id, amount_cents, source, category, received_on)
     VALUES (gen_random_uuid(), 500, $1, 'Other', CURRENT_DATE) RETURNING currency, origin, bank_ref, import_batch_id`,
    [this.sourceFor('typed')],
  );
  this.storedRow = result.rows[0];
});

Then('the stored {kind} has currency {string} and origin {string}', function (_table, currency, origin) {
  assert.equal(this.storedRow.currency, currency);
  assert.equal(this.storedRow.origin, origin);
  assert.equal(this.storedRow.bank_ref, null);
  assert.equal(this.storedRow.import_batch_id, null);
});

When('I attempt to insert a typed {kind} with {word} {string}', async function (table, column, value) {
  assert.ok(['currency', 'origin'].includes(column), `Unexpected column ${column}`);
  await attempt(
    this,
    `INSERT INTO ${table} (id, amount_cents, source, category, received_on, ${column})
     VALUES (gen_random_uuid(), 500, $1, 'Other', CURRENT_DATE, $2)`,
    [this.sourceFor('bad-value'), value],
  );
});

Then('the database rejects it with the check {string}', function (constraint) {
  assert.ok(this.dbError, 'Expected the database to reject the write');
  assert.equal(this.dbError.code, '23514', this.dbError.message);
  assert.equal(this.dbError.constraint, constraint);
});

Then('the database rejects it with a check on {string}', function (table) {
  assert.ok(this.dbError, 'Expected the database to reject the write');
  assert.equal(this.dbError.code, '23514', this.dbError.message);
  assert.equal(this.dbError.table, table);
});

Given('an import batch {string}', async function (alias) {
  await insertBatch(this, alias);
});

When('I attempt to insert a {kind} that is {}', async function (table, shape) {
  const batch = batchId(this, 'b1');
  const shapes = {
    'from the bank without a batch': { origin: 'bt', ref: this.sourceFor('r1'), category: 'other', batch: null },
    'from the bank without category': { origin: 'bt', ref: this.sourceFor('r2'), category: null, batch },
    'typed but with a bank ref': { origin: 'manual', ref: this.sourceFor('r3'), category: null, batch: null },
  };
  const row = shapes[shape.trim()];
  assert.ok(row, `Unknown shape "${shape}"`);
  await attempt(
    this,
    `INSERT INTO ${table} (id, amount_cents, source, category, received_on, currency, origin, bank_ref, bank_category, import_batch_id)
     VALUES (gen_random_uuid(), 1000, $1, 'Other', CURRENT_DATE, 'RON', $2, $3, $4, $5)`,
    [this.sourceFor('shape'), row.origin, row.ref, row.category, row.batch],
  );
});

Given('a bank {kind} with reference {string} in batch {string}', async function (table, ref, alias) {
  await bankRow(this, table, { ref: this.sourceFor(ref), batch: batchId(this, alias) });
});

When('I attempt to insert a bank {kind} with reference {string} in batch {string}', async function (table, ref, alias) {
  try {
    await bankRow(this, table, { ref: this.sourceFor(ref), batch: batchId(this, alias) });
    this.dbError = undefined;
  } catch (error) {
    this.dbError = error;
  }
});

Then('the database rejects it as a duplicate of {string}', function (index) {
  assert.ok(this.dbError, 'Expected the database to reject the duplicate');
  assert.equal(this.dbError.code, '23505', this.dbError.message);
  assert.equal(this.dbError.constraint, index);
});

When('I insert {int} bank expenses without a reference in batch {string}', async function (count, alias) {
  for (let i = 0; i < count; i += 1) {
    await bankRow(this, 'expenses', { ref: null, batch: batchId(this, alias) });
  }
});

Then('batch {string} has {int} expenses', async function (alias, count) {
  const result = await this.database.query(
    'SELECT COUNT(*)::int AS count FROM expenses WHERE import_batch_id = $1',
    [batchId(this, alias)],
  );
  assert.equal(result.rows[0].count, count);
});

When('I attempt to delete the import batch {string}', async function (alias) {
  await attempt(this, 'DELETE FROM import_batches WHERE id = $1', [batchId(this, alias)]);
});

Then('the database refuses because rows still reference the batch', function () {
  assert.ok(this.dbError, 'Expected the delete to fail');
  assert.equal(this.dbError.code, '23503', this.dbError.message);
});

When(
  'I attempt to insert an import batch with period from {string} to {string}',
  async function (from, to) {
    await attempt(
      this,
      `INSERT INTO import_batches (id, file_name, period_from, period_to, rows_read, imported, left_out,
         already_present, total_in_cents, total_out_cents, days_checked, days_mismatched)
       VALUES (gen_random_uuid(), $1, $2, $3, 0, 0, 0, 0, 0, 0, 0, 0)`,
      [this.sourceFor('period'), from, to],
    );
  },
);

When('I attempt to insert an import batch with {int} rows read', async function (rowsRead) {
  await attempt(
    this,
    `INSERT INTO import_batches (id, file_name, rows_read, imported, left_out, already_present,
       total_in_cents, total_out_cents, days_checked, days_mismatched)
     VALUES (gen_random_uuid(), $1, $2, 0, 0, 0, 0, 0, 0, 0)`,
    [this.sourceFor('rows'), rowsRead],
  );
});

When('I attempt to remember a category for direction {string}', async function (direction) {
  await attempt(
    this,
    `INSERT INTO learned_categories (key, direction, bank_category) VALUES ($1, $2, 'other')`,
    [this.sourceFor('learned'), direction],
  );
});

When('I attempt to record a deposit of {int} cents', async function (amount) {
  await attempt(this, 'INSERT INTO deposit_ledger (account, amount_cents) VALUES ($1, $2)', [
    this.sourceFor('deposit'),
    amount,
  ]);
});

Given(
  'a deposit {string} of {int} cents opened by batch {string}',
  async function (account, amount, alias) {
    await this.database.query(
      'INSERT INTO deposit_ledger (account, amount_cents, opened_on, batch_id) VALUES ($1, $2, CURRENT_DATE, $3)',
      [this.sourceFor(account), amount, batchId(this, alias)],
    );
  },
);

When('the import batch {string} is deleted after its rows are gone', async function (alias) {
  await this.database.query('DELETE FROM import_batches WHERE id = $1', [batchId(this, alias)]);
});

Then('the deposit {string} no longer points at a batch', async function (account) {
  const result = await this.database.query('SELECT batch_id FROM deposit_ledger WHERE account = $1', [
    this.sourceFor(account),
  ]);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].batch_id, null);
});

When('I run the bank import migration again inside a rolled back transaction', async function () {
  const sql = fs.readFileSync(migrationPath, 'utf8');
  try {
    await this.database.query('BEGIN');
    await this.database.query(sql);
    this.dbError = undefined;
  } catch (error) {
    this.dbError = error;
  } finally {
    await this.database.query('ROLLBACK');
  }
});

Then('it succeeds', function () {
  assert.equal(this.dbError, undefined, this.dbError?.message);
});
