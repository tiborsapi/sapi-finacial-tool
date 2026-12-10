const { Given, When, Then } = require('@cucumber/cucumber');
const { expect } = require('../../support/world');

Given('the exchange rate of {string} on {string} is {float}', async function (currency, date, rate) {
  const response = await this.page.request.put(`${this.baseUrl}/api/exchange-rates`, {
    data: { currency, date, rate },
  });
  expect(response.status()).toBe(204);
});

Given(
  'I create a {string} income of {int} cents in {string} received on {string} through the API',
  async function (alias, amountCents, currency, receivedOn) {
    const response = await this.page.request.post(`${this.baseUrl}/api/incomes`, {
      data: {
        amount_cents: amountCents,
        currency,
        source: this.sourceFor(alias),
        category: 'Salary',
        description: null,
        received_on: receivedOn,
      },
    });
    expect(response.status()).toBe(201);
  },
);

When('I reload the dashboard and search for the {string} income', async function (alias) {
  await this.page.reload();
  await this.page.getByLabel('Search income').fill(this.sourceFor(alias));
});

Then('the {string} income shows {string} converted to {string}', async function (alias, original, converted) {
  const cell = this.page.getByRole('row').filter({ hasText: this.sourceFor(alias) }).locator('.amount-cell');
  await expect(cell).toContainText(original);
  await expect(cell).toContainText(converted);
});

When(
  'I record a {string} income of {string} in {string} received on {string} in the form',
  async function (alias, amount, currency, receivedOn) {
    const source = this.sourceFor(alias);
    await this.page.getByRole('button', { name: /Add income/ }).click();
    const dialog = this.page.getByRole('dialog');
    await dialog.getByLabel('Source').fill(source);
    await dialog.getByLabel(/Amount/).fill(amount);
    await dialog.getByLabel('Currency').selectOption(currency);
    await dialog.getByLabel('Received on').fill(receivedOn);
    await dialog.getByRole('button', { name: 'Add income' }).click();
    await expect(dialog).toBeHidden();
    await this.page.getByLabel('Search income').fill(source);
    await expect(this.page.getByRole('row').filter({ hasText: source })).toBeVisible();
  },
);

When('I choose {string} as the display currency', async function (currency) {
  await this.page.getByLabel('Display currency').selectOption(currency);
});

Then('the income total is {string}', async function (total) {
  await expect(this.page.locator('.summary-main .summary-value')).toHaveText(total);
});

Then('the display currency is still {string}', async function (currency) {
  await expect(this.page.getByLabel('Display currency')).toHaveValue(currency);
});

Then('the {string} income is stored as {int} cents in {string}', async function (alias, cents, currency) {
  const result = await this.database.query(
    'SELECT amount_cents, currency FROM incomes WHERE source = $1',
    [this.sourceFor(alias)],
  );
  expect(result.rowCount).toBe(1);
  expect(Number(result.rows[0].amount_cents)).toBe(cents);
  expect(result.rows[0].currency).toBe(currency);
});
