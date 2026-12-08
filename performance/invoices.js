import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  scenarios: { invoice_api: { executor: 'constant-vus', vus: 5, duration: '30s' } },
  thresholds: { http_req_failed: ['rate<0.01'], http_req_duration: ['p(95)<500'] },
};

const baseUrl = __ENV.BASE_URL || 'http://localhost:8080';

export default function () {
  const list = http.get(`${baseUrl}/api/invoices?per_page=100`);
  check(list, { 'invoice list returns 200': (response) => response.status === 200 });
  const payload = JSON.stringify({ invoice_number: `perf-${__VU}-${__ITER}`, amount_cents: 125050, issued_on: '2026-01-01', due_on: '2026-12-31', notes: 'performance test' });
  const created = http.post(`${baseUrl}/api/invoices`, payload, { headers: { 'Content-Type': 'application/json' } });
  check(created, { 'invoice create returns 201': (response) => response.status === 201 });
  if (created.status === 201) {
    const deleted = http.del(`${baseUrl}/api/invoices/${created.json().id}`);
    check(deleted, { 'invoice delete returns 204': (response) => response.status === 204 });
  }
  sleep(1);
}
