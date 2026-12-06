const { Given, When, Then } = require('@cucumber/cucumber');
const { expect } = require('../../support/world');

Given('the income API is reachable', async function () {
  const response = await fetch(`${this.baseUrl}/api/incomes?per_page=1`);
  expect(response.status, 'The income API should return HTTP 200').toBe(200);
});

Given('these incomes exist', async function (table) {
  for (const row of table.hashes()) {
    await this.createIncomeThroughApi({
      alias: row.alias,
      amountCents: row.amount_cents,
      category: row.category,
      receivedOn: row.received_on,
    });
  }
});

async function requestSummary(world, from, to, extraQuery = '') {
  const params = new URLSearchParams();
  const resolvedFrom = world.withYear(from);
  const resolvedTo = world.withYear(to);
  if (resolvedFrom !== '') params.set('from', resolvedFrom);
  if (resolvedTo !== '') params.set('to', resolvedTo);
  const query = [params.toString(), extraQuery].filter(Boolean).join('&');
  const response = await fetch(`${world.baseUrl}/api/incomes/summary${query ? `?${query}` : ''}`);
  world.summaryStatus = response.status;
  world.summaryBody = await response.json();
}

When('I request the income summary from {string} to {string}', async function (from, to) {
  await requestSummary(this, from, to);
});

When(
  'I request the income summary from {string} to {string} with the extra query {string}',
  async function (from, to, extraQuery) {
    await requestSummary(this, from, to, extraQuery);
  },
);

Then('the income summary response status is {int}', function (status) {
  expect(this.summaryStatus, JSON.stringify(this.summaryBody)).toBe(status);
});

Then('the income summary total is {int} cents', function (total) {
  expect(this.summaryBody.total_cents).toBe(total);
});

Then('the income summary categories are', function (table) {
  const expected = table.hashes().map((row) => ({
    category: row.category,
    total_cents: Number(row.total_cents),
    count: Number(row.count),
  }));
  expect(this.summaryBody.by_category).toEqual(expected);
});

Then('the income summary has no categories', function () {
  expect(this.summaryBody.by_category).toEqual([]);
});

Then('the income summary category order is {string}', function (order) {
  const actual = this.summaryBody.by_category.map((item) => item.category).join(', ');
  expect(actual).toBe(order);
});

Then('the income summary period is {string} to {string}', function (from, to) {
  expect(this.summaryBody.from).toBe(this.withYear(from));
  expect(this.summaryBody.to).toBe(this.withYear(to));
});

Then('the income summary error mentions {string}', function (message) {
  expect(this.summaryBody.error).toContain(message);
});

Then(
  'the income summary equals the database totals from {string} to {string}',
  async function (from, to) {
    const bound = (value) => {
      const resolved = this.withYear(value);
      return resolved === '' ? null : resolved;
    };
    const result = await this.database.query(
      `SELECT category,
              SUM(amount_cents)::BIGINT AS total_cents,
              COUNT(*)::BIGINT AS count
       FROM incomes
       WHERE ($1::date IS NULL OR received_on >= $1::date)
         AND ($2::date IS NULL OR received_on <= $2::date)
       GROUP BY category
       ORDER BY total_cents DESC, category ASC`,
      [bound(from), bound(to)],
    );
    const fromDatabase = result.rows.map((row) => ({
      category: row.category,
      total_cents: Number(row.total_cents),
      count: Number(row.count),
    }));
    expect(this.summaryBody.by_category).toEqual(fromDatabase);
    expect(this.summaryBody.total_cents).toBe(
      fromDatabase.reduce((sum, row) => sum + row.total_cents, 0),
    );
  },
);
