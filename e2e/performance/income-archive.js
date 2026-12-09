const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { Client } = require('pg');

const baseUrl = process.env.E2E_BASE_URL || 'http://localhost:8081';
const databaseUrl =
  process.env.E2E_DATABASE_URL ||
  'postgres://finance:finance_dev_password@localhost:5433/finance_db';
const sourcePrefix = `perf-archive-${randomUUID()}-`;
const recordCount = 10_000;
const pageSize = 50;

async function request(path, options) {
  const start = performance.now();
  const response = await fetch(new URL(path, baseUrl), {
    ...options,
    signal: AbortSignal.timeout(10_000),
  });
  assert.equal(response.status, 200, `${options?.method ?? 'GET'} ${path}`);
  const data = await response.json();
  return { data, duration: performance.now() - start };
}

async function listPage(archived, page) {
  const params = new URLSearchParams({
    archived: String(archived),
    q: sourcePrefix,
    page: String(page),
    per_page: String(pageSize),
  });
  const { data: result, duration } = await request(`/api/incomes?${params}`);
  assert.equal(result.pagination.total_items, recordCount / 2);
  assert.equal(result.pagination.page, page);
  assert.equal(result.data.length, pageSize);
  assert.ok(result.data.every((income) => income.archived === archived));
  return duration;
}

async function setArchive(id, archived) {
  const { data: income, duration } = await request(`/api/incomes/${id}/archive`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ archived }),
  });
  assert.equal(income.id, id);
  assert.equal(income.archived, archived);
  return duration;
}

function assertLatency(label, durations, limit) {
  durations.sort((left, right) => left - right);
  const p95 = durations[Math.ceil(durations.length * 0.95) - 1];
  console.log(`${label} p95 ${p95.toFixed(1)} ms (${durations.length} requests, limit ${limit} ms)`);
  assert.ok(p95 < limit, `${label} p95 exceeded the ${limit} ms limit`);
}

async function run() {
  const database = new Client({ connectionString: databaseUrl });
  await database.connect();
  try {
    await database.query(
      `INSERT INTO incomes (id, amount_cents, source, category, received_on, archived)
       SELECT gen_random_uuid(), n * 100, $1 || n, 'Other',
              DATE '2026-01-01' + (n % 365), n % 2 = 0
       FROM generate_series(1, $2::integer) AS series(n)`,
      [sourcePrefix, recordCount],
    );
    const { rows: [record] } = await database.query(
      'SELECT id FROM incomes WHERE source = $1',
      [`${sourcePrefix}1`],
    );

    await listPage(false, 1);
    await listPage(true, 1);
    const activeReads = [];
    const archivedReads = [];
    const workers = await Promise.allSettled(Array.from({ length: 4 }, async (_, worker) => {
      for (let offset = 0; offset < 5; offset += 1) {
        const page = worker * 5 + offset + 1;
        activeReads.push(await listPage(false, page));
        archivedReads.push(await listPage(true, page));
      }
    }));
    for (const worker of workers) {
      if (worker.status === 'rejected') throw worker.reason;
    }

    const writes = [];
    for (let index = 0; index < 10; index += 1) {
      writes.push(await setArchive(record.id, true));
      writes.push(await setArchive(record.id, false));
    }

    assertLatency('Active lists', activeReads, 2_000);
    assertLatency('Archived lists', archivedReads, 2_000);
    assertLatency('Archive and restore', writes, 1_000);
  } finally {
    try {
      await database.query('DELETE FROM incomes WHERE source LIKE $1', [`${sourcePrefix}%`]);
    } finally {
      await database.end();
    }
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
