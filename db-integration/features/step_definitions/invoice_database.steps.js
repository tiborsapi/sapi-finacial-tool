const { randomUUID } = require('node:crypto');
const { Given, When, Then } = require('@cucumber/cucumber');
const assert = require('node:assert/strict');

/** Column values of a valid open, issued invoice; each scenario overrides what it tests. */
const VALID_INVOICE = {
  direction: 'issued',
  partner_name: 'BDD Partner Ltd.',
  amount_cents: 150000,
  issue_date: '2026-12-01',
  due_date: '2026-12-15',
};

/** The single rule each invalid row breaks, as column overrides of a valid invoice. */
const BROKEN_RULES = {
  'an amount of zero': { amount_cents: 0 },
  'a negative amount': { amount_cents: -1 },
  'a due date before the issue date': { due_date: '2026-11-30' },
  'status paid without a payment date': { status: 'paid' },
  'status open with a payment date': { status: 'open', paid_on: '2026-12-10' },
  'a payment date before the issue date': { status: 'paid', paid_on: '2026-11-30' },
  'an unknown status': { status: 'overdue' },
  'an unknown direction': { direction: 'sideways' },
  'a linked income on a received invoice': { direction: 'received', income_id: 'linked income' },
};

async function insertIncome(world, alias) {
  const result = await world.database.query(
    `INSERT INTO incomes (id, amount_cents, source, category, received_on)
     VALUES (gen_random_uuid(), 150000, $1, 'Business', '2026-12-10')
     RETURNING id`,
    [world.sourceFor(alias)],
  );
  return result.rows[0].id;
}

/** Inserts an invoice row with the given column overrides and returns its id. */
async function insertInvoice(world, alias, overrides = {}) {
  const values = { ...VALID_INVOICE, invoice_number: world.invoiceNumberFor(alias), ...overrides };
  if (values.income_id === 'linked income') values.income_id = await insertIncome(world, `${alias}-income`);

  const columns = Object.keys(values);
  const placeholders = columns.map((_, index) => `$${index + 2}`);
  const result = await world.database.query(
    `INSERT INTO invoices (id, ${columns.join(', ')})
     VALUES ($1, ${placeholders.join(', ')})
     RETURNING id`,
    [randomUUID(), ...Object.values(values)],
  );
  world.invoiceIds.set(alias, result.rows[0].id);
  return result.rows[0].id;
}

async function attempt(world, insert) {
  world.insertError = undefined;
  try {
    await insert();
  } catch (error) {
    world.insertError = error;
  }
}

async function storedInvoice(world, alias) {
  const result = await world.database.query(
    `SELECT status, paid_on::text AS paid_on, income_id
     FROM invoices WHERE LOWER(invoice_number) = LOWER($1)`,
    [world.invoiceNumberFor(alias)],
  );
  return result.rows[0];
}

function assertRejected(world, code, constraint) {
  assert.ok(world.insertError, 'Expected the database to reject the invoice');
  assert.equal(world.insertError.code, code, world.insertError.message);
  assert.equal(world.insertError.constraint, constraint);
}

Given('the invoice database is available', async function () {
  const result = await this.database.query('SELECT to_regclass($1) AS table_name', [
    'public.invoices',
  ]);
  assert.equal(
    result.rows[0].table_name,
    'invoices',
    'Expected the invoices table; start the backend once to apply its migrations',
  );
});

When('I inspect the invoice database schema', async function () {
  const columns = await this.database.query(
    `SELECT column_name, data_type, is_nullable
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'invoices'`,
  );
  this.invoiceColumns = new Map(columns.rows.map((row) => [row.column_name, row]));

  const constraints = await this.database.query(
    `SELECT conname, contype, pg_get_constraintdef(oid) AS definition
     FROM pg_constraint
     WHERE conrelid = 'public.invoices'::regclass`,
  );
  this.invoiceConstraints = new Map(constraints.rows.map((row) => [row.conname, row]));

  const indexes = await this.database.query(
    `SELECT indexname, indexdef
     FROM pg_indexes
     WHERE schemaname = 'public' AND tablename = 'invoices'`,
  );
  this.invoiceIndexes = new Map(indexes.rows.map((row) => [row.indexname, row.indexdef]));
});

Then('the invoices table has the required columns', function () {
  const expected = {
    id: ['uuid', 'NO'],
    invoice_number: ['character varying', 'NO'],
    direction: ['character varying', 'NO'],
    partner_name: ['character varying', 'NO'],
    amount_cents: ['bigint', 'NO'],
    issue_date: ['date', 'NO'],
    due_date: ['date', 'NO'],
    status: ['character varying', 'NO'],
    paid_on: ['date', 'YES'],
    description: ['character varying', 'YES'],
    income_id: ['uuid', 'YES'],
    created_at: ['timestamp with time zone', 'NO'],
    updated_at: ['timestamp with time zone', 'NO'],
  };
  for (const [name, [dataType, nullable]] of Object.entries(expected)) {
    const column = this.invoiceColumns.get(name);
    assert.ok(column, `Expected invoices.${name} to exist`);
    assert.equal(column.data_type, dataType, `invoices.${name} type`);
    assert.equal(column.is_nullable, nullable, `invoices.${name} nullability`);
  }
});

Then('the invoices table has the named business rule constraints', function () {
  for (const name of [
    'invoices_amount_cents_check',
    'invoices_direction_check',
    'invoices_status_check',
    'invoices_due_after_issue',
    'invoices_paid_on_matches_status',
    'invoices_income_only_when_issued',
  ]) {
    assert.equal(this.invoiceConstraints.get(name)?.contype, 'c', `Expected CHECK constraint ${name}`);
  }
  const foreignKey = this.invoiceConstraints.get('invoices_income_id_fkey');
  assert.ok(foreignKey, 'Expected a foreign key from invoices.income_id to incomes');
  assert.match(foreignKey.definition, /REFERENCES incomes\(id\) ON DELETE SET NULL/);
});

Then('the invoices table has a unique index on the lower-cased invoice number', function () {
  assert.match(
    this.invoiceIndexes.get('invoices_number_unique_idx') ?? '',
    /CREATE UNIQUE INDEX .* \(lower\(\(invoice_number\)::text\)\)/,
  );
});

Then('the invoices table has the expected lookup indexes', function () {
  assert.match(this.invoiceIndexes.get('invoices_status_due_date_idx') ?? '', /\(status, due_date\)/);
  assert.match(this.invoiceIndexes.get('invoices_issue_date_idx') ?? '', /\(issue_date DESC\)/);
  assert.match(this.invoiceIndexes.get('invoices_income_id_idx') ?? '', /\(income_id\)/);
});

When(
  'I insert an issued invoice {string} of {int} cents issued on {string} and due on {string}',
  async function (alias, amountCents, issueDate, dueDate) {
    await insertInvoice(this, alias, {
      amount_cents: amountCents,
      issue_date: issueDate,
      due_date: dueDate,
    });
  },
);

Given('an issued invoice {string} is stored', async function (alias) {
  await insertInvoice(this, alias);
});

Then(
  'the stored invoice {string} has status {string} and no payment date',
  async function (alias, status) {
    const invoice = await storedInvoice(this, alias);
    assert.equal(invoice.status, status);
    assert.equal(invoice.paid_on, null);
  },
);

When('I mark the invoice {string} as paid on {string}', async function (alias, paidOn) {
  const result = await this.database.query(
    `UPDATE invoices SET status = 'paid', paid_on = $2, updated_at = NOW() WHERE id = $1`,
    [this.invoiceIds.get(alias), paidOn],
  );
  assert.equal(result.rowCount, 1);
});

Then(
  'the stored invoice {string} has status {string} and payment date {string}',
  async function (alias, status, paidOn) {
    const invoice = await storedInvoice(this, alias);
    assert.equal(invoice.status, status);
    assert.equal(invoice.paid_on, paidOn);
  },
);

When('I delete the invoice {string}', async function (alias) {
  await this.database.query('DELETE FROM invoices WHERE id = $1', [this.invoiceIds.get(alias)]);
});

Then('the invoice {string} is no longer stored', async function (alias) {
  assert.equal(await storedInvoice(this, alias), undefined);
});

When(
  'I insert another invoice with the number of {string} in upper case',
  async function (alias) {
    await attempt(this, () =>
      insertInvoice(this, `${alias}-upper`, {
        invoice_number: this.invoiceNumberFor(alias).toUpperCase(),
      }),
    );
  },
);

When('I attempt to insert an invoice {string} with {}', async function (alias, rule) {
  const overrides = BROKEN_RULES[rule];
  assert.ok(overrides, `Unknown rule "${rule}"`);
  await attempt(this, () => insertInvoice(this, alias, overrides));
});

When('I attempt to insert an invoice {string} linked to a missing income', async function (alias) {
  await attempt(this, () => insertInvoice(this, alias, { income_id: randomUUID() }));
});

Then(
  'the database rejects the invoice with a unique violation of {string}',
  function (constraint) {
    assertRejected(this, '23505', constraint);
  },
);

Then(
  'the database rejects the invoice with a check violation of {string}',
  function (constraint) {
    assertRejected(this, '23514', constraint);
  },
);

Then(
  'the database rejects the invoice with a foreign key violation of {string}',
  function (constraint) {
    assertRejected(this, '23503', constraint);
  },
);

Given('an issued invoice {string} is linked to a stored income', async function (alias) {
  await insertInvoice(this, alias, { income_id: 'linked income' });
  const invoice = await storedInvoice(this, alias);
  assert.ok(invoice.income_id, 'Expected the invoice to be linked to an income');
  this.linkedIncomeIds.set(alias, invoice.income_id);
});

When('I delete the income linked to the invoice {string}', async function (alias) {
  const result = await this.database.query('DELETE FROM incomes WHERE id = $1', [
    this.linkedIncomeIds.get(alias),
  ]);
  assert.equal(result.rowCount, 1);
});

Then(
  'the invoice {string} is still stored without a linked income',
  async function (alias) {
    const invoice = await storedInvoice(this, alias);
    assert.ok(invoice, 'Expected the invoice to survive the deletion of its income');
    assert.equal(invoice.income_id, null);
  },
);
