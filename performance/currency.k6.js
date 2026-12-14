// Load test of the multi-currency feature: listing incomes converted into a
// display currency, and saving an income in a foreign currency.
// Thresholds come from NFR-01: list under 2 s, create under 1 s.
import http from 'k6/http';
import { check, fail, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://host.docker.internal:8081';
const RECORDS = Number(__ENV.RECORDS || 1000);
const PREFIX = 'perf-currency';
const CURRENCIES = ['USD', 'EUR', 'GBP', 'CHF', 'HUF', 'RON'];
// Units of each currency per 1 EUR. EUR is the pivot and has no stored rate.
const RATES = { USD: 1.1, GBP: 0.85, CHF: 0.95, HUF: 390, RON: 4.97 };

export const options = {
  setupTimeout: '5m',
  teardownTimeout: '5m',
  scenarios: {
    // A single-user application: a few parallel requests are already generous.
    browsing: { executor: 'constant-vus', vus: 5, duration: '30s' },
  },
  thresholds: {
    'http_req_duration{name:list}': ['p(95)<2000'],
    'http_req_duration{name:create}': ['p(95)<1000'],
    http_req_failed: ['rate==0'],
    checks: ['rate==1'],
  },
};

const json = (name) => ({ headers: { 'Content-Type': 'application/json' }, tags: { name } });

/** A date in 2001, `day` days after 1 January. */
const dateOf = (day) => new Date(Date.UTC(2001, 0, 1 + day)).toISOString().slice(0, 10);

export function setup() {
  // One year of rates, so the per-row rate lookup has a realistic table to search.
  for (let day = 0; day < 365; day += 1) {
    for (const [currency, rate] of Object.entries(RATES)) {
      const response = http.put(
        `${BASE_URL}/api/exchange-rates`,
        JSON.stringify({ date: dateOf(day), currency, rate }),
        json('rate'),
      );
      if (response.status !== 204) fail(`Could not store a rate: ${response.status}`);
    }
  }

  for (let index = 0; index < RECORDS; index += 1) {
    const response = http.post(
      `${BASE_URL}/api/incomes`,
      JSON.stringify({
        amount_cents: 1000 + index,
        currency: CURRENCIES[index % CURRENCIES.length],
        source: `${PREFIX}-${index}`,
        category: 'Salary',
        description: null,
        received_on: dateOf(index % 365),
      }),
      json('create'),
    );
    if (response.status !== 201) fail(`Could not create an income: ${response.status}`);
  }
}

export default function () {
  // Sorting by amount is the most expensive case: every row has to be
  // converted before the first page can be chosen.
  const currency = CURRENCIES[__ITER % CURRENCIES.length];
  const response = http.get(
    `${BASE_URL}/api/incomes?q=${PREFIX}&display_currency=${currency}&sort_by=amount&per_page=8`,
    { tags: { name: 'list' } },
  );
  check(response, {
    'list answers 200': (r) => r.status === 200,
    'all records are converted': (r) =>
      r.status === 200 && r.json('incomplete') === false && r.json('pagination.total_items') === RECORDS,
  });
  sleep(0.1);
}

export function teardown() {
  for (;;) {
    const response = http.get(`${BASE_URL}/api/incomes?q=${PREFIX}&per_page=100`, {
      tags: { name: 'cleanup' },
    });
    const rows = response.status === 200 ? response.json('data') : [];
    if (rows.length === 0) return;
    for (const row of rows) {
      const deleted = http.del(`${BASE_URL}/api/incomes/${row.id}`, null, { tags: { name: 'cleanup' } });
      if (deleted.status !== 204) fail(`Could not delete an income: ${deleted.status}`);
    }
  }
}
