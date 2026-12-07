#!/usr/bin/env node
/*
 * Performance tests PT-01..PT-04 for GET /api/incomes/summary.
 * (PT-05, the chart render time, is the Vitest test CategorySummaryChart.perf.test.tsx.)
 *
 * Seeds rows with the source prefix "perf-", drives the API with a pool of
 * concurrent clients, prints p50/p95/max per scenario and fails (exit code 1)
 * when a p95 or error-rate target is missed. Only "perf-%" rows are removed.
 *
 * Use a dedicated or disposable database: the summary aggregates ALL rows, so
 * other data in the table changes the measured data size (the report shows it).
 *
 * Environment:
 *   PERF_BASE_URL           default http://localhost:8080 (the backend directly)
 *                           Do not point this at the nginx proxy (8081) for load runs: without
 *                           upstream keep-alive it opens a new backend connection per request
 *                           and returns 502 once it runs out of ephemeral ports.
 *   PERF_DATABASE_URL       default the Compose development database
 *   PERF_ONLY               comma separated ids, e.g. PT-01,PT-04
 *   PERF_THRESHOLD_FACTOR   multiplies every p95 target (slower machines), default 1
 */

const http = require('node:http');
const https = require('node:https');

const KEEP_ALIVE_SOCKETS = 64;
const httpAgent = new http.Agent({ keepAlive: true, maxSockets: KEEP_ALIVE_SOCKETS });
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: KEEP_ALIVE_SOCKETS });

const os = require('node:os');
const { writeFile } = require('node:fs/promises');
const { performance } = require('node:perf_hooks');
const { Client } = require('pg');

const BASE_URL = process.env.PERF_BASE_URL || 'http://localhost:8080';
const DATABASE_URL =
  process.env.PERF_DATABASE_URL ||
  'postgres://finance:finance_dev_password@localhost:5433/finance_db';
const FACTOR = Number(process.env.PERF_THRESHOLD_FACTOR || 1);
const ONLY = (process.env.PERF_ONLY || '').split(',').map((id) => id.trim()).filter(Boolean);
const CATEGORIES = ['Salary', 'Freelance', 'Investments', 'Business', 'Other'];

// Targets from the feature plan (local Compose environment, not production SLOs).
const SCENARIOS = [
  { id: 'PT-01', rows: 1_000, clients: 1, requests: 100, p95Ms: 100, maxErrorRate: 0 },
  { id: 'PT-02', rows: 10_000, clients: 10, durationMs: 30_000, p95Ms: 250, maxErrorRate: 0.01 },
  { id: 'PT-03', rows: 100_000, clients: 20, durationMs: 30_000, p95Ms: 750, maxErrorRate: 0.01 },
  {
    id: 'PT-04',
    rows: 100_000,
    clients: 1,
    requests: 50,
    kind: 'filtered-and-unfiltered',
    range: { from: '2022-01-01', to: '2022-12-31' },
  },
];

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[index];
}

function summaryUrl(range) {
  const params = new URLSearchParams();
  if (range?.from) params.set('from', range.from);
  if (range?.to) params.set('to', range.to);
  const query = params.toString();
  return `${BASE_URL}/api/incomes/summary${query ? `?${query}` : ''}`;
}

async function seed(db, rows) {
  await db.query("DELETE FROM incomes WHERE source LIKE 'perf-%'");
  await db.query(
    `INSERT INTO incomes (id, amount_cents, source, category, description, received_on)
     SELECT gen_random_uuid(),
            100 + (g * 37) % 500000,
            'perf-' || g,
            (ARRAY['Salary','Freelance','Investments','Business','Other'])[1 + g % 5],
            NULL,
            DATE '2020-01-01' + (g % 2000)
     FROM generate_series(1, $1::int) AS g`,
    [rows],
  );
  await db.query('ANALYZE incomes');
}

async function expectedFromDatabase(db, range) {
  const { rows } = await db.query(
    `SELECT category, SUM(amount_cents)::BIGINT AS total_cents, COUNT(*)::BIGINT AS count
     FROM incomes
     WHERE ($1::date IS NULL OR received_on >= $1) AND ($2::date IS NULL OR received_on <= $2)
     GROUP BY category ORDER BY total_cents DESC, category ASC`,
    [range?.from ?? null, range?.to ?? null],
  );
  return rows.map((row) => ({
    category: row.category,
    total_cents: Number(row.total_cents),
    count: Number(row.count),
  }));
}

function call(url) {
  const startedAt = performance.now();
  const client = url.startsWith('https:') ? https : http;
  const agent = url.startsWith('https:') ? httpsAgent : httpAgent;

  return new Promise((resolve) => {
    const finish = (ok, body, error) =>
      resolve({ ok, body, error, elapsed: performance.now() - startedAt });

    const request = client.get(url, { agent, timeout: 10_000 }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          const ok = response.statusCode === 200 && Array.isArray(body.by_category);
          finish(ok, body, ok ? undefined : `HTTP ${response.statusCode}`);
        } catch {
          finish(false, null, `HTTP ${response.statusCode} (not JSON)`);
        }
      });
    });
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', (error) => finish(false, null, error.code || error.message));
  });
}

async function load({ url, clients, requests, durationMs }) {
  const latencies = [];
  let failures = 0;
  const errors = new Map();
  let sent = 0;
  const deadline = durationMs ? performance.now() + durationMs : Infinity;
  const startedAt = performance.now();

  async function worker() {
    while (true) {
      if (requests !== undefined && sent >= requests) return;
      if (performance.now() >= deadline) return;
      sent += 1;
      const result = await call(url);
      latencies.push(result.elapsed);
      if (!result.ok) {
        failures += 1;
        errors.set(result.error, (errors.get(result.error) ?? 0) + 1);
      }
    }
  }

  await Promise.all(Array.from({ length: clients }, worker));
  const seconds = (performance.now() - startedAt) / 1000;
  latencies.sort((left, right) => left - right);
  return {
    requests: latencies.length,
    failures,
    errorRate: latencies.length ? failures / latencies.length : 1,
    p50: percentile(latencies, 50),
    p95: percentile(latencies, 95),
    max: latencies.at(-1) ?? 0,
    rps: latencies.length / seconds,
    errors: Object.fromEntries(errors),
  };
}

async function explain(db, range) {
  const { rows } = await db.query(
    `EXPLAIN (ANALYZE, BUFFERS OFF, TIMING OFF)
     SELECT category, COALESCE(SUM(amount_cents), 0)::BIGINT, COUNT(*)::BIGINT
     FROM incomes
     WHERE ($1::date IS NULL OR received_on >= $1) AND ($2::date IS NULL OR received_on <= $2)
     GROUP BY category`,
    [range?.from ?? null, range?.to ?? null],
  );
  return rows.map((row) => row['QUERY PLAN']);
}

function fmt(value) {
  return value.toFixed(1).padStart(8);
}

async function main() {
  const db = new Client({ connectionString: DATABASE_URL });
  await db.connect();
  const report = [];
  let failed = false;

  try {
    const health = await call(summaryUrl());
    if (!health.ok) {
      throw new Error(`GET ${summaryUrl()} did not return a valid summary. Is the stack running?`);
    }
    const { rows: counts } = await db.query(
      "SELECT COUNT(*) FILTER (WHERE source NOT LIKE 'perf-%') AS other FROM incomes",
    );
    const otherRows = Number(counts[0].other);

    console.log('Income summary performance tests');
    console.log(`  API:        ${BASE_URL}`);
    console.log(`  Hardware:   ${os.cpus().length} x ${os.cpus()[0]?.model ?? 'cpu'}, ${(os.totalmem() / 2 ** 30).toFixed(1)} GiB RAM`);
    console.log(`  Node:       ${process.version}`);
    console.log(`  Categories: ${CATEGORIES.length}`);
    console.log(`  Non-perf rows already in the table: ${otherRows}`);
    if (otherRows > 0) {
      console.log('  WARNING: the table holds other data; use a dedicated test database for clean numbers.');
    }
    console.log('');
    console.log('  id     rows      clients  requests  fail%     p50 ms    p95 ms    max ms   req/s  target     result');

    let seededRows = -1;
    for (const scenario of SCENARIOS) {
      if (ONLY.length && !ONLY.includes(scenario.id)) continue;
      // Give closed connections time to be released between scenarios.
      await new Promise((resolve) => setTimeout(resolve, 3000));
      if (seededRows !== scenario.rows) {
        await seed(db, scenario.rows);
        seededRows = scenario.rows;
      }

      if (scenario.kind === 'filtered-and-unfiltered') {
        for (const [label, range] of [['unfiltered', undefined], ['date-filtered', scenario.range]]) {
          const sample = await call(summaryUrl(range));
          const expected = await expectedFromDatabase(db, range);
          const correct = JSON.stringify(sample.body?.by_category) === JSON.stringify(expected);
          const stats = await load({ url: summaryUrl(range), clients: scenario.clients, requests: scenario.requests });
          const passed = correct && stats.failures === 0;
          failed ||= !passed;
          console.log(
            `  ${scenario.id} ${String(scenario.rows).padStart(8)} ${String(scenario.clients).padStart(8)} ${String(stats.requests).padStart(9)} ${(stats.errorRate * 100).toFixed(1).padStart(5)}%${fmt(stats.p50)} ${fmt(stats.p95)} ${fmt(stats.max)} ${stats.rps.toFixed(0).padStart(7)}  ${label.padEnd(10)} ${passed ? 'PASS (result matches SQL)' : 'FAIL'}`,
          );
          if (stats.failures > 0) console.log(`         errors: ${JSON.stringify(stats.errors)}`);
          report.push({ id: scenario.id, label, rows: scenario.rows, correct, ...stats, passed });
        }
        console.log(`\n  EXPLAIN ANALYZE, date-filtered summary query, ${scenario.rows} rows:`);
        for (const line of await explain(db, scenario.range)) console.log(`    ${line}`);
        console.log('');
        continue;
      }

      const target = scenario.p95Ms * FACTOR;
      const stats = await load({ url: summaryUrl(), ...scenario });
      const passed = stats.p95 < target && stats.errorRate <= scenario.maxErrorRate;
      failed ||= !passed;
      console.log(
        `  ${scenario.id} ${String(scenario.rows).padStart(8)} ${String(scenario.clients).padStart(8)} ${String(stats.requests).padStart(9)} ${(stats.errorRate * 100).toFixed(1).padStart(5)}%${fmt(stats.p50)} ${fmt(stats.p95)} ${fmt(stats.max)} ${stats.rps.toFixed(0).padStart(7)}  <${String(target).padEnd(7)} ${passed ? 'PASS' : 'FAIL'}`,
      );
      if (stats.failures > 0) console.log(`         errors: ${JSON.stringify(stats.errors)}`);
      report.push({ id: scenario.id, rows: scenario.rows, targetP95Ms: target, ...stats, passed });
    }
  } finally {
    await db.query("DELETE FROM incomes WHERE source LIKE 'perf-%'").catch(() => undefined);
    await db.end();
  }

  await writeFile(
    'last-run.json',
    JSON.stringify({ at: new Date().toISOString(), baseUrl: BASE_URL, results: report }, null, 2),
  );
  console.log(failed ? '\nResult: FAILED' : '\nResult: all performance targets met');
  process.exitCode = failed ? 1 : 0;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});