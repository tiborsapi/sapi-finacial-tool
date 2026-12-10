const { When, Then } = require('@cucumber/cucumber');
const { expect } = require('../../support/world');

When('I switch the language to {string}', async function (language) {
  await this.page.getByLabel('Language').selectOption({ label: language });
});

Then('the dashboard is shown in Hungarian', async function () {
  await expect(this.page.locator('h1')).toContainText('Bevételek');
  await expect(this.page.getByRole('button', { name: /Bevétel hozzáadása/ })).toBeVisible();
  await expect(this.page.locator('html')).toHaveAttribute('lang', 'hu');
  await expect(this.page).toHaveTitle('Pénzügykezelő');
});

Then('the {string} income has the category label {string}', async function (alias, label) {
  const row = this.page.getByRole('row').filter({ hasText: this.sourceFor(alias) });
  await expect(row.locator('.category')).toHaveText(label);
});

When('I reload the page', async function () {
  await this.page.reload();
});

Then('the {string} income is stored with the category {string}', async function (alias, category) {
  const row = await this.findIncome(alias);
  expect(row.category).toBe(category);
});
