const { Given, When, Then, After } = require('@cucumber/cucumber');
const assert = require('node:assert/strict');

After(async function () {
  if (this.database) {
    const exists = await this.database.query("SELECT to_regclass('public.budgets') AS tbl");
    if (exists.rows[0]?.tbl) {
      await this.database.query("DELETE FROM budgets WHERE description LIKE 'dbbdd-%'");
    }
  }
});

Given('the budget database is available', async function () {
  this.budgetIds = this.budgetIds || new Map();
  this.budgetData = this.budgetData || new Map();

  const result = await this.database.query('SELECT to_regclass($1) AS table_name', [
    'public.budgets',
  ]);
  assert.equal(
    result.rows[0].table_name,
    'budgets',
    'Expected the budgets table; start the backend once to apply its migration',
  );
});

When('I inspect the budget database schema', async function () {
  const columns = await this.database.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'budgets'`,
  );
  this.budgetColumnNames = new Set(columns.rows.map((row) => row.column_name));

  const indexes = await this.database.query(
    `SELECT indexname
     FROM pg_indexes
     WHERE schemaname = 'public' AND tablename = 'budgets'`,
  );
  this.budgetIndexNames = new Set(indexes.rows.map((row) => row.indexname));

  const constraints = await this.database.query(
    `SELECT pg_get_constraintdef(constraint_row.oid) AS definition
     FROM pg_constraint AS constraint_row
     JOIN pg_class AS table_row ON table_row.oid = constraint_row.conrelid
     JOIN pg_namespace AS schema_row ON schema_row.oid = table_row.relnamespace
     WHERE schema_row.nspname = 'public' AND table_row.relname = 'budgets'`,
  );
  this.budgetConstraintDefinitions = constraints.rows.map((row) => row.definition);
});

Then('the budgets table has the required columns', function () {
  for (const column of [
    'id',
    'category',
    'limit_cents',
    'spent_cents',
    'month',
    'description',
    'created_at',
    'updated_at',
  ]) {
    assert.ok(this.budgetColumnNames.has(column), `Expected budgets.${column} to exist`);
  }
  assert.ok(
    this.budgetConstraintDefinitions.some((definition) =>
      /CHECK\s*\(\(*\s*limit_cents\s*>\s*0\s*\)*\)/i.test(definition),
    ),
    'Expected the database to enforce a positive limit_cents value',
  );
});

Then('the budgets table has the expected lookup indexes', function () {
  assert.ok(this.budgetIndexNames.has('budgets_month_idx'));
  assert.ok(this.budgetIndexNames.has('budgets_category_idx'));
});

When(
  'I insert a {string} budget for category {string} in month {string} with limit {int} cents and spent {int} cents',
  async function (alias, category, month, limitCents, spentCents) {
    const description = `dbbdd-${alias}`;
    const result = await this.database.query(
      `INSERT INTO budgets (id, category, limit_cents, spent_cents, month, description)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5)
       RETURNING id`,
      [category, limitCents, spentCents, month, description],
    );
    this.budgetIds.set(alias, result.rows[0].id);
    this.budgetData.set(alias, {
      category,
      limitCents,
      spentCents,
      month,
      description,
    });
  },
);

Then(
  'the {string} budget is persisted with its submitted values',
  async function (alias) {
    const result = await this.database.query(
      `SELECT category, limit_cents, spent_cents, month, description
       FROM budgets WHERE id = $1`,
      [this.budgetIds.get(alias)],
    );
    const expected = this.budgetData.get(alias);
    assert.equal(result.rowCount, 1);
    assert.equal(result.rows[0].category, expected.category);
    assert.equal(Number(result.rows[0].limit_cents), expected.limitCents);
    assert.equal(Number(result.rows[0].spent_cents), expected.spentCents);
    assert.equal(result.rows[0].month, expected.month);
    assert.equal(result.rows[0].description, expected.description);
  },
);

When(
  'I update the {string} budget limit to {int} cents and spent to {int} cents',
  async function (alias, limitCents, spentCents) {
    await this.database.query(
      `UPDATE budgets
       SET limit_cents = $2, spent_cents = $3, updated_at = NOW()
       WHERE id = $1`,
      [this.budgetIds.get(alias), limitCents, spentCents],
    );
    const expected = this.budgetData.get(alias);
    this.budgetData.set(alias, { ...expected, limitCents, spentCents });
  },
);

Then(
  'the {string} budget is persisted with the updated values',
  async function (alias) {
    const result = await this.database.query(
      'SELECT limit_cents, spent_cents FROM budgets WHERE id = $1',
      [this.budgetIds.get(alias)],
    );
    const expected = this.budgetData.get(alias);
    assert.equal(result.rowCount, 1);
    assert.equal(Number(result.rows[0].limit_cents), expected.limitCents);
    assert.equal(Number(result.rows[0].spent_cents), expected.spentCents);
  },
);

When('I delete the {string} budget', async function (alias) {
  await this.database.query('DELETE FROM budgets WHERE id = $1', [
    this.budgetIds.get(alias),
  ]);
});

Then('the {string} budget no longer exists', async function (alias) {
  const result = await this.database.query('SELECT 1 FROM budgets WHERE id = $1', [
    this.budgetIds.get(alias),
  ]);
  assert.equal(result.rowCount, 0);
});

When(
  'I attempt to insert an invalid {string} budget with limit {int} cents',
  async function (alias, limitCents) {
    try {
      await this.database.query(
        `INSERT INTO budgets (id, category, limit_cents, spent_cents, month, description)
         VALUES (gen_random_uuid(), 'Other', $1, 0, '2099-06', $2)`,
        [limitCents, `dbbdd-${alias}`],
      );
      this.budgetInsertError = undefined;
    } catch (error) {
      this.budgetInsertError = error;
    }
  },
);

Then('the database rejects the budget because its limit must be positive', function () {
  assert.ok(this.budgetInsertError, 'Expected the insert to fail');
  assert.equal(this.budgetInsertError.code, '23514');
  assert.equal(this.budgetInsertError.constraint, 'budgets_limit_cents_check');
});

Then('the {string} budget was not persisted', async function (alias) {
  const result = await this.database.query(
    'SELECT 1 FROM budgets WHERE description = $1',
    [`dbbdd-${alias}`],
  );
  assert.equal(result.rowCount, 0);
});