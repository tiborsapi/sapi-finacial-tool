const { Given, When, Then } = require('@cucumber/cucumber');
const { expect } = require('../../support/world');

Given('the invoice page is open', async function () { const response = await this.page.goto(`${this.baseUrl}/invoices`); expect(response?.status()).toBe(200); await expect(this.page.locator('h1')).toContainText('Invoices'); });
When('I add invoice {string} for {string} with due date {string}', async function (number, amount, dueOn) { this.invoiceNumbers.add(number); await this.page.getByRole('button', { name: /Add invoice/ }).click(); const dialog = this.page.getByRole('dialog'); await dialog.getByLabel('Invoice number').fill(number); await dialog.getByLabel(/Amount/).fill(amount); await dialog.getByLabel('Issued on').fill('2026-01-01'); await dialog.getByLabel('Due on').fill(dueOn); await dialog.getByRole('button', { name: 'Save invoice' }).click(); });
Then('invoice {string} is displayed', async function (number) { await expect(this.page.getByRole('row').filter({ hasText: number })).toBeVisible(); });
When('I mark invoice {string} as paid', async function (number) { await this.page.getByRole('row').filter({ hasText: number }).getByRole('button', { name: 'Mark paid' }).click(); });
Then('invoice {string} has the paid status', async function (number) { await expect(this.page.getByRole('row').filter({ hasText: number }).getByText('paid')).toBeVisible(); });
When('I edit invoice {string} to amount {string}', async function (number, amount) { const row = this.page.getByRole('row').filter({ hasText: number }); await row.getByRole('button', { name: 'Edit' }).click(); const dialog = this.page.getByRole('dialog'); await dialog.getByLabel(/Amount/).fill(amount); await dialog.getByRole('button', { name: 'Save invoice' }).click(); });
Then('invoice {string} shows amount {string}', async function (number, amount) { await expect(this.page.getByRole('row').filter({ hasText: number }).getByText(amount)).toBeVisible(); });
When('I delete invoice {string}', async function (number) { this.page.once('dialog', (dialog) => dialog.accept()); await this.page.getByRole('row').filter({ hasText: number }).getByRole('button', { name: 'Delete' }).click(); });
Then('invoice {string} is absent', async function (number) { await expect(this.page.getByRole('row').filter({ hasText: number })).toHaveCount(0); });
