const { Given, Then, When } = require('@cucumber/cucumber');
const { expect } = require('../../support/world');

Given('I remember the stored {string} income', async function (alias) {
  this.originalIncome = await this.findIncome(alias);
  expect(this.originalIncome?.archived).toBe(false);
});

When('I archive the {string} income', async function (alias) {
  await this.page.getByRole('button', { name: `Archive ${this.sourceFor(alias)}`, exact: true }).click();
  await expect(this.page.getByRole('status')).toHaveText('Income archived.');
});

Then('the {string} income is hidden from the list', async function (alias) {
  await expect(this.page.getByRole('row').filter({ hasText: this.sourceFor(alias) })).toHaveCount(0);
});

Then('the stored {string} income is archived with its original details', async function (alias) {
  expect(await this.findIncome(alias)).toEqual({ ...this.originalIncome, archived: true });
});

When('I reopen the Archived view for the {string} income', async function (alias) {
  await this.page.reload();
  await this.page.getByLabel('Search income').fill(this.sourceFor(alias));
  await this.page.getByRole('button', { name: 'Archived', exact: true }).click();
  await expect(this.page.getByRole('button', { name: 'Archived', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

When('I restore the {string} income', async function (alias) {
  await this.page.getByRole('button', { name: `Restore ${this.sourceFor(alias)}`, exact: true }).click();
  await expect(this.page.getByRole('status')).toHaveText('Income restored.');
});

Then('the stored {string} income is active with its original details', async function (alias) {
  expect(await this.findIncome(alias)).toEqual(this.originalIncome);
});

When('I open the Active income view', async function () {
  await this.page.getByRole('button', { name: 'Active', exact: true }).click();
});
