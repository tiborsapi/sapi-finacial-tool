const { defineStep, Given, When, Then, After } = require('@cucumber/cucumber');
const { expect } = require('../../support/world');

function budgetNoteFor(world, alias) {
  return `bdd-budget-${world.sourcePrefix}-${alias}`;
}

async function findBudgetRow(world, alias) {
  const note = budgetNoteFor(world, alias);
  const result = await world.database.query(
    `SELECT id, category, limit_cents, spent_cents, month, description
     FROM budgets WHERE description = $1`,
    [note],
  );
  return result.rows[0];
}

async function addBudget(world, alias, category, month, limit, spent) {
  const note = budgetNoteFor(world, alias);
  await world.page.getByRole('button', { name: /Add budget/ }).click();
  const dialog = world.page.getByRole('dialog');
  await dialog.getByLabel('Category').selectOption(category);
  await dialog.getByLabel('Month', { exact: true }).fill(month);
  await dialog.getByLabel(/Monthly limit/).fill(limit);
  await dialog.getByLabel(/Spent so far/).fill(spent);
  await dialog.getByLabel(/Note/).fill(note);
  await dialog.getByRole('button', { name: 'Add budget' }).click();

  await world.page.getByLabel('Search budgets').fill(note);
  await expect(world.page.getByRole('row').filter({ hasText: note })).toBeVisible();

  world.budgetRecords.set(alias, {
    category,
    month,
    limitCents: Math.round(Number(limit) * 100),
    spentCents: Math.round(Number(spent) * 100),
    note,
  });
}

After(async function () {
  if (this.database) {
    await this.database.query("DELETE FROM budgets WHERE description LIKE 'bdd-budget-%'");
  }
});

Given('the budgets dashboard is open', async function () {
  this.budgetIds = this.budgetIds || new Map();
  this.budgetRecords = this.budgetRecords || new Map();

  const response = await this.page.goto(this.baseUrl);
  expect(response, 'The same-origin development site must be reachable').not.toBeNull();
  expect(response.status(), 'The development site should return HTTP 200').toBe(200);

  await this.page.getByRole('button', { name: 'Budgets' }).click();
  await expect(this.page.locator('h1')).toContainText('Budgets');

  const apiResponse = await this.page.request.get(`${this.baseUrl}/api/budgets`);
  expect(apiResponse.status(), 'The same-origin budgets API should return HTTP 200').toBe(200);
});

defineStep(
  'I add a {string} budget for category {string} in month {string} with limit {string} and spent {string}',
  async function (alias, category, month, limit, spent) {
    await addBudget(this, alias, category, month, limit, spent);
  },
);

Then('the {string} budget is displayed', async function (alias) {
  const note = budgetNoteFor(this, alias);
  await expect(this.page.getByRole('row').filter({ hasText: note })).toBeVisible();
});

Then('the {string} budget is displayed with spent {string}', async function (alias, spent) {
  const note = budgetNoteFor(this, alias);
  const row = this.page.getByRole('row').filter({ hasText: note });
  await expect(row).toBeVisible();
  await expect(row.locator('.amount-cell')).toContainText(spent);
});

Then('the {string} budget is saved in the database', async function (alias) {
  const row = await findBudgetRow(this, alias);
  const expected = this.budgetRecords.get(alias);
  expect(row, `Expected ${expected.note} to be stored`).toBeDefined();
  this.budgetIds.set(alias, row.id);
  expect(row.category).toBe(expected.category);
  expect(row.month).toBe(expected.month);
  expect(Number(row.limit_cents)).toBe(expected.limitCents);
  expect(Number(row.spent_cents)).toBe(expected.spentCents);
});

Then(
  'the {string} budget is saved in the database with limit {int} cents and spent {int} cents',
  async function (alias, limitCents, spentCents) {
    const row = await findBudgetRow(this, alias);
    expect(row, `Expected budget ${alias} to be stored`).toBeDefined();
    this.budgetIds.set(alias, row.id);
    expect(Number(row.limit_cents)).toBe(limitCents);
    expect(Number(row.spent_cents)).toBe(spentCents);
  },
);

When(
  'I update the {string} budget to limit {string} and spent {string}',
  async function (alias, limit, spent) {
    const expected = this.budgetRecords.get(alias);
    const row = await findBudgetRow(this, alias);
    expect(row, `Expected ${expected.note} to exist before editing`).toBeDefined();
    this.budgetIds.set(alias, row.id);

    await this.page.getByRole('button', { name: `Edit ${expected.category} budget` }).click();
    const dialog = this.page.getByRole('dialog');
    await dialog.getByLabel(/Monthly limit/).fill(limit);
    await dialog.getByLabel(/Spent so far/).fill(spent);
    await dialog.getByRole('button', { name: 'Save changes' }).click();

    await this.page.getByLabel('Search budgets').fill(expected.note);
    await expect(this.page.getByRole('row').filter({ hasText: expected.note })).toBeVisible();
  },
);

When('I delete the {string} budget', async function (alias) {
  const expected = this.budgetRecords.get(alias);
  const row = await findBudgetRow(this, alias);
  expect(row, `Expected ${expected.note} to exist before deleting`).toBeDefined();
  this.budgetIds.set(alias, row.id);

  this.page.once('dialog', (dialog) => dialog.accept());
  await this.page.getByRole('button', { name: `Delete ${expected.category} budget` }).click();
  await expect(this.page.getByRole('row').filter({ hasText: expected.note })).toHaveCount(0);
});

Then('the {string} budget is absent from the database', async function (alias) {
  const row = await findBudgetRow(this, alias);
  expect(row).toBeUndefined();
});

Then(
  'the backend logs {string} for the {string} budget',
  async function (eventName, alias) {
    if (!this.dockerAvailable) {
      return;
    }

    const budgetId = this.budgetIds.get(alias);
    expect(budgetId, `No database id was captured for ${alias}`).toBeDefined();

    await expect
      .poll(
        async () => {
          const logs = await this.backendLogs();
          return logs.includes(eventName) && logs.includes(budgetId);
        },
        { message: `Expected backend logs to contain ${eventName} for ${budgetId}`, timeout: 10_000 },
      )
      .toBe(true);
  },
);