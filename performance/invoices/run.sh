#!/usr/bin/env bash
# Runs the invoice performance tests PT-01..PT-06 (plan/feature_invoices.md, 5.4)
# against a running Compose stack, then removes the test data again.
#
#   performance/invoices/run.sh
#
# Settings (environment variables):
#   BASE_URL      the backend API, default http://localhost:8080 (straight to the backend:
#                 the targets are API-level, and the development proxy is not tuned for load)
#   DURATION      length of the timed scenarios, default 30s
#   DB_CONTAINER  the PostgreSQL container, default the Compose "db" service
#   K6            the k6 command, default "k6"; for example, to run it in Docker:
#                 K6="docker run --rm -i --network host -v $PWD/performance/invoices:/work -w /work grafana/k6"
set -euo pipefail

cd "$(dirname "$0")"
BASE_URL="${BASE_URL:-http://localhost:8080}"
DURATION="${DURATION:-30s}"
K6="${K6:-k6}"
DB_CONTAINER="${DB_CONTAINER:-$(docker compose ps -q db)}"
mkdir -p results
failed=()

sql() {
  docker exec -i "$DB_CONTAINER" psql -q -v ON_ERROR_STOP=1 -U finance -d finance_db "$@"
}

seed() {
  echo "== Seeding $1 invoices"
  sql -v count="$1" < seed.sql
}

# k6 <id> <scenario> [extra k6 options...]: runs one scenario and records a failure.
k6_run() {
  local id="$1" scenario="$2"
  shift 2
  echo "== $id ($scenario)"
  if ! $K6 run --quiet -e SCENARIO="$scenario" -e BASE_URL="$BASE_URL" -e DURATION="$DURATION" \
    --summary-export "results/$id.json" "$@" invoices.k6.js; then
    failed+=("$id")
  fi
}

median() {
  node -e "console.log(require('./results/$1.json').metrics.http_req_duration.med)"
}

trap 'echo "== Removing the test invoices"; sql < cleanup.sql' EXIT

seed 1000
k6_run PT-01 PT-01
k6_run PT-05-1k PT-01 --no-thresholds

seed 10000
k6_run PT-02 PT-02
k6_run PT-05-10k PT-01 --no-thresholds

seed 100000
k6_run PT-03 PT-03
k6_run PT-05-100k PT-01 --no-thresholds

echo "== PT-06 (query plan of the overdue list at 100k invoices)"
sql < explain.sql | tee results/PT-06.txt
if ! grep -q 'invoices_status_due_date_idx' results/PT-06.txt || grep -q 'Seq Scan on invoices' results/PT-06.txt; then
  echo 'PT-06: expected the (status, due_date) index and no full table scan'
  failed+=(PT-06)
fi

k6_run PT-04 PT-04

echo "== PT-05 (median response time as the data grows tenfold)"
small="$(median PT-05-1k)" medium="$(median PT-05-10k)" large="$(median PT-05-100k)"
echo "1k: ${small} ms, 10k: ${medium} ms, 100k: ${large} ms"
if ! node -e "
  const [small, medium, large] = process.argv.slice(1).map(Number);
  // At most ten times slower for ten times the data, with 1 ms of slack for tiny timings.
  process.exit(medium <= 10 * small + 1 && large <= 10 * medium + 1 ? 0 : 1);
" "$small" "$medium" "$large"; then
  echo 'PT-05: the response time grew faster than the data'
  failed+=(PT-05)
fi

if ((${#failed[@]})); then
  echo "FAILED: ${failed[*]}"
  exit 1
fi
echo 'All invoice performance tests passed.'
