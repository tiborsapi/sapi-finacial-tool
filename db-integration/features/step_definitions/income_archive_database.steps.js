const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { After, Given, Then, When } = require('@cucumber/cucumber');

const migrations = process.env.DB_TEST_MIGRATIONS_DIR ||
  path.resolve(__dirname, '../../../backend/migrations');

Given('the original income schema contains an income record', async function () {
  const schema = `archive_test_${randomUUID().replaceAll('-', '')}`;
  await this.database.query('BEGIN');
  this.archiveMigrationTransaction = true;
  await this.database.query(`CREATE SCHEMA ${schema}`);
  await this.database.query(`SET LOCAL search_path TO ${schema}`);
  await this.database.query(await readFile(path.join(migrations, '0001_create_incomes.sql'), 'utf8'));

  const result = await this.database.query(
    `INSERT INTO incomes (id, amount_cents, source, category, description, received_on)
     VALUES (gen_random_uuid(), 72550, 'Legacy client', 'Freelance', 'Original note', '2026-05-01')
     RETURNING *`,
  );
  this.originalIncome = result.rows[0];
});

When('the income archive migration is applied', async function () {
  await this.database.query(await readFile(path.join(migrations, '0002_archive_incomes.sql'), 'utf8'));
});

Then('the existing record keeps its details and is active', async function () {
  const result = await this.database.query('SELECT * FROM incomes');
  assert.deepEqual(result.rows, [{ ...this.originalIncome, archived: false }]);
});

Then('new income records default to active and require an archive status', async function () {
  const result = await this.database.query(
    `INSERT INTO incomes (id, amount_cents, source, category, received_on)
     VALUES (gen_random_uuid(), 500, 'New client', 'Other', '2026-05-02')
     RETURNING archived`,
  );
  assert.equal(result.rows[0].archived, false);
  await assert.rejects(this.database.query('UPDATE incomes SET archived = NULL'), { code: '23502' });
});

After(async function () {
  if (this.archiveMigrationTransaction) await this.database.query('ROLLBACK');
});
