const { Given, When, Then } = require('@cucumber/cucumber');
const assert = require('node:assert/strict');

Given('the invoice database is available', async function () {
  const result = await this.database.query("SELECT to_regclass('public.invoices') AS table_name");
  assert.equal(result.rows[0].table_name, 'invoices');
});

When('I inspect the invoice database schema', async function () {
  const result = await this.database.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'invoices'`);
  this.invoiceColumns = new Set(result.rows.map((row) => row.column_name));
  const constraints = await this.database.query(`SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid = 'public.invoices'::regclass`);
  this.invoiceConstraints = constraints.rows.map((row) => row.definition);
});

Then('the invoice table has the required columns and constraints', function () {
  for (const column of ['id', 'transaction_id', 'invoice_number', 'amount_cents', 'issued_on', 'due_on', 'status', 'notes', 'created_at', 'updated_at']) assert.ok(this.invoiceColumns.has(column));
  assert.ok(this.invoiceConstraints.some((value) => /amount_cents > 0/i.test(value)));
  assert.ok(this.invoiceConstraints.some((value) => /due_on >= issued_on/i.test(value)));
});

When('I insert invoice {string} for {int} cents due on {string}', async function (number, amount, dueOn) {
  const result = await this.database.query(`INSERT INTO invoices (id, invoice_number, amount_cents, issued_on, due_on) VALUES (gen_random_uuid(), $1, $2, '2026-05-01', $3) RETURNING id`, [number, amount, dueOn]);
  this.invoiceIds.set(number, result.rows[0].id);
});
Then('invoice {string} is persisted with status {string}', async function (number, status) { const result = await this.database.query('SELECT status FROM invoices WHERE id = $1', [this.invoiceIds.get(number)]); assert.equal(result.rows[0].status, status); });
When('I mark invoice {string} as paid', async function (number) { await this.database.query("UPDATE invoices SET status = 'paid' WHERE id = $1", [this.invoiceIds.get(number)]); });
Then('invoice {string} has status {string}', async function (number, status) { const result = await this.database.query('SELECT status FROM invoices WHERE id = $1', [this.invoiceIds.get(number)]); assert.equal(result.rows[0].status, status); });
When('I delete invoice {string}', async function (number) { await this.database.query('DELETE FROM invoices WHERE id = $1', [this.invoiceIds.get(number)]); });
Then('invoice {string} no longer exists', async function (number) { const result = await this.database.query('SELECT 1 FROM invoices WHERE id = $1', [this.invoiceIds.get(number)]); assert.equal(result.rowCount, 0); });
When('I attempt to insert invoice {string} with issue date {string} and due date {string}', async function (number, issuedOn, dueOn) { try { await this.database.query('INSERT INTO invoices (id, invoice_number, amount_cents, issued_on, due_on) VALUES (gen_random_uuid(), $1, 100, $2, $3)', [number, issuedOn, dueOn]); this.invoiceInsertError = null; } catch (error) { this.invoiceInsertError = error; } });
Then('the database rejects the invoice date range', function () { assert.equal(this.invoiceInsertError?.code, '23514'); });
When('I insert an overdue invoice {string}', async function (number) { const result = await this.database.query("INSERT INTO invoices (id, invoice_number, amount_cents, issued_on, due_on) VALUES (gen_random_uuid(), $1, 100, CURRENT_DATE - INTERVAL '2 days', CURRENT_DATE - INTERVAL '1 day') RETURNING id", [number]); this.invoiceIds.set(number, result.rows[0].id); });
Then('invoice {string} has effective status {string}', async function (number, status) { const result = await this.database.query("SELECT CASE WHEN status = 'open' AND due_on < CURRENT_DATE THEN 'overdue' ELSE status END AS effective_status FROM invoices WHERE id = $1", [this.invoiceIds.get(number)]); assert.equal(result.rows[0].effective_status, status); });
