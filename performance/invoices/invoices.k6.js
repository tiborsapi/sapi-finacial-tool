// k6 load tests for /api/invoices (plan/feature_invoices.md, section 5.4).
// Pick one with SCENARIO=PT-01..PT-04; run.sh seeds the data each one needs and runs them all.
import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
const SCENARIO = __ENV.SCENARIO || 'PT-02';
const DURATION = __ENV.DURATION || '30s';

/** Filter combinations a user typically applies, for the mixed read load. */
const MIXED_FILTERS = [
  '',
  'status=open',
  'status=paid&sort_by=amount_cents&sort_order=desc',
  'direction=received',
  'q=Perf%20Partner%2042',
  'overdue=true',
  'sort_by=issue_date&sort_order=desc&page=5',
  'from=2026-01-01&to=2026-06-30&sort_by=partner_name',
];

const SCENARIOS = {
  'PT-01': {
    p95: 50,
    scenario: { executor: 'per-vu-iterations', vus: 1, iterations: 100, exec: 'listFirstPage' },
  },
  'PT-02': {
    p95: 150,
    scenario: { executor: 'constant-vus', vus: 10, duration: DURATION, exec: 'listWithMixedFilters' },
  },
  'PT-03': {
    p95: 500,
    scenario: { executor: 'constant-vus', vus: 20, duration: DURATION, exec: 'listOverdue' },
  },
  'PT-04': {
    p95: 50,
    scenario: { executor: 'constant-vus', vus: 10, duration: DURATION, exec: 'createInvoice' },
  },
};

const selected = SCENARIOS[SCENARIO];
if (!selected) throw new Error(`Unknown SCENARIO "${SCENARIO}"; use one of ${Object.keys(SCENARIOS)}`);

export const options = {
  scenarios: { [SCENARIO]: selected.scenario },
  thresholds: {
    http_req_failed: ['rate==0'],
    http_req_duration: [`p(95)<${selected.p95}`],
    checks: ['rate==1'],
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'max'],
};

function list(query) {
  const response = http.get(`${BASE_URL}/api/invoices?${query}`, { tags: { name: 'GET /api/invoices' } });
  check(response, {
    'list returns a page of invoices': (r) => r.status === 200 && Array.isArray(r.json('data')),
  });
}

export function listFirstPage() {
  list('');
}

export function listWithMixedFilters() {
  list(MIXED_FILTERS[exec.scenario.iterationInTest % MIXED_FILTERS.length]);
}

export function listOverdue() {
  list('overdue=true&per_page=20');
}

/** Run start, so numbers stay unique when the test is repeated without a cleanup. */
const RUN = Date.now().toString(36);

export function createInvoice() {
  const today = new Date().toISOString().slice(0, 10);
  const response = http.post(
    `${BASE_URL}/api/invoices`,
    JSON.stringify({
      invoice_number: `perf-w-${RUN}-${exec.vu.idInTest}-${exec.vu.iterationInScenario}`,
      direction: 'issued',
      partner_name: 'Perf Writer',
      amount_cents: 12345,
      issue_date: today,
      due_date: today,
    }),
    { headers: { 'Content-Type': 'application/json' }, tags: { name: 'POST /api/invoices' } },
  );
  check(response, { 'create returns 201': (r) => r.status === 201 });
}
