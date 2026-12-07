const { Given, When, Then } = require('@cucumber/cucumber');
const { expect } = require('../../support/world');

function chart(world) {
  return world.page.getByTestId('category-chart');
}

function legendRow(world, category) {
  return chart(world).locator(`.chart-legend li[data-category="${category}"]`);
}

Given('these incomes were saved through the API', async function (table) {
  for (const row of table.hashes()) {
    await this.createIncomeThroughApi({
      alias: row.alias,
      amountCents: row.amount_cents,
      category: row.category,
      receivedOn: row.received_on,
    });
  }
});

Given(
  '{int} more {string} incomes of {int} cents were saved through the API in {string}',
  async function (count, category, amountCents, yearMonth) {
    for (let index = 1; index <= count; index += 1) {
      await this.createIncomeThroughApi({
        alias: `more-${yearMonth}-${index}`,
        amountCents,
        category,
        receivedOn: `${yearMonth}-${String(index).padStart(2, '0')}`,
      });
    }
  },
);

When('I show the period from {string} to {string}', async function (from, to) {
  await this.page.getByLabel('Start date').fill(this.withYear(from));
  await this.page.getByLabel('End date').fill(this.withYear(to));
  // Let the list and the chart settle on the new range before asserting.
  await expect(chart(this)).toContainText(
    from === to ? this.withYear(from) : `${this.withYear(from)} to ${this.withYear(to)}`,
  );
});

When('I search the income list for {string}', async function (text) {
  await this.page.getByLabel('Search income').fill(this.withYear(text));
  await expect(this.page.getByText('No matching income')).toBeVisible();
});

When('I clear the income list filters', async function () {
  await this.page.getByLabel('Search income').fill('');
  await this.page.getByLabel('Filter by category').selectOption('');
  await expect(this.page.locator('tbody tr')).toHaveCount(8);
});

When(
  'I add a {string} income of {string} in category {string} received on {string}',
  async function (alias, amount, category, receivedOn) {
    const source = this.sourceFor(alias);
    await this.page.getByRole('button', { name: /Add income/ }).click();
    const dialog = this.page.getByRole('dialog');
    await dialog.getByLabel('Source').fill(source);
    await dialog.getByLabel(/Amount/).fill(amount);
    await dialog.getByLabel('Category').selectOption(category);
    await dialog.getByLabel('Received on').fill(this.withYear(receivedOn));
    await dialog.getByRole('button', { name: 'Add income' }).click();
    await expect(dialog).toHaveCount(0);
    this.incomeAmounts.set(alias, Math.round(Number(amount) * 100));
  },
);

Then(
  'the chart shows {string} with {string} and {string}',
  async function (category, amount, percent) {
    const row = legendRow(this, category);
    await expect(row).toBeVisible();
    await expect(row.locator('.chart-amount')).toHaveText(amount);
    await expect(row.locator('.chart-percent')).toHaveText(percent);
    await expect(
      chart(this).locator(`svg [data-category="${category}"]`),
    ).toHaveCount(1);
  },
);

Then('the chart does not show {string}', async function (category) {
  await expect(legendRow(this, category)).toHaveCount(0);
  await expect(chart(this).locator(`svg [data-category="${category}"]`)).toHaveCount(0);
});

Then('the chart shows no income for the period', async function () {
  await expect(this.page.getByTestId('category-chart-empty')).toContainText(
    'No income in this period',
  );
  await expect(chart(this).getByRole('img')).toHaveCount(0);
});

Then('the chart total matches the database from {string} to {string}', async function (from, to) {
  const result = await this.database.query(
    `SELECT category, SUM(amount_cents)::BIGINT AS total
     FROM incomes WHERE received_on >= $1 AND received_on <= $2
     GROUP BY category`,
    [this.withYear(from), this.withYear(to)],
  );
  const grand = result.rows.reduce((sum, row) => sum + Number(row.total), 0);
  for (const row of result.rows) {
    const share = ((Number(row.total) / grand) * 100).toFixed(1);
    await expect(legendRow(this, row.category).locator('.chart-percent')).toHaveText(`${share}%`);
  }
  await expect(chart(this).locator('.chart-legend li')).toHaveCount(result.rows.length);
});
