# Performance test

A [k6](https://k6.io) script (run in Docker) calls every income and expense endpoint against a seeded
database and prints p50, p95, p99 and max latency per endpoint. It runs locally only, not in CI.

```sh
./perf/run.sh                  # 1k, 10k and 100k rows per table, one user
VUS=10 ./perf/run.sh           # same, with 10 concurrent users
SIZES=10000 ITER=50 P95_MS=200 ./perf/run.sh   # one size, fewer iterations, tighter p95 limit
NO_BUILD=1 ./perf/run.sh       # reuse the existing backend image
```

It needs Docker. The first run builds an optimised backend image, which takes a few minutes. The test uses
its own database (`finance_perf`) and a release-mode backend on port 8090, so your development data is
never touched. A run fails if any endpoint's p95 is above `P95_MS` (default 300 ms) or any response has the
wrong status. To clean up afterwards:

```sh
docker compose --profile perf rm -sf backend-release k6
docker compose exec db psql -U finance -d postgres -c "DROP DATABASE finance_perf"
```

## What it does

`seed.sql` fills `incomes` and `expenses` with the same number of rows, derived from the row number so every
run sees identical data. Each iteration then calls, for both kinds: list with defaults, search with and
without matches, category and date filter, sort by amount and by source, the last page, get by id, and
create, update and delete (which leave the table the same size). With several users, the iterations are
shared between them.

## Results

Run on 2026-11-30: MacBook (Apple M4, 10 cores, 16 GB), Docker Desktop with 10 CPUs and 3.8 GiB, release
backend, `postgres:16-alpine` untuned, `grafana/k6:0.54.0`. The backend, database and k6 share that one VM,
so k6 competes with the backend for CPU. 100 iterations per size. Numbers are indicative; compare only
with runs on the same machine.

Incomes, milliseconds, **p95 / p99 / max**. Expenses are in the same range: within about 15% on the list
endpoints, and noisier on the sub-10 ms single-record ones.

**One user**

| endpoint | 1k rows | 10k rows | 100k rows |
|---|---:|---:|---:|
| list, defaults | 0.3 / 0.3 / 0.4 | 1.4 / 2.0 / 3.8 | 4.4 / 4.8 / 6.8 |
| list, search with matches | 1.1 / 1.1 / 1.2 | 9.8 / 14.5 / 15.1 | 49.4 / 50.6 / 55.5 |
| list, search with no matches | 1.0 / 1.0 / 1.0 | 8.6 / 9.3 / 15.9 | 94.0 / 96.7 / 97.0 |
| list, category + date filter | 0.3 / 0.3 / 0.6 | 0.7 / 1.2 / 1.3 | 4.6 / 5.1 / 5.5 |
| list, sort by amount | 0.3 / 0.3 / 0.3 | 1.3 / 1.3 / 1.4 | 7.5 / 9.2 / 12.1 |
| list, sort by source | 0.3 / 0.3 / 0.5 | 1.5 / 1.9 / 2.6 | 8.1 / 8.7 / 15.9 |
| list, last page | 0.4 / 0.4 / 0.4 | 2.2 / 2.3 / 2.4 | 27.4 / 28.4 / 29.7 |
| get by id | 0.1 / 0.1 / 0.2 | 0.2 / 0.3 / 0.4 | 0.2 / 0.3 / 0.3 |
| create | 0.2 / 0.4 / 0.7 | 0.4 / 0.5 / 0.5 | 0.7 / 1.3 / 2.1 |
| update | 0.2 / 0.3 / 0.4 | 0.3 / 0.4 / 0.6 | 0.4 / 0.6 / 0.7 |
| delete | 0.2 / 0.2 / 0.3 | 0.3 / 0.3 / 0.4 | 0.4 / 0.6 / 1.0 |

**Ten users**

| endpoint | 1k rows | 10k rows | 100k rows |
|---|---:|---:|---:|
| list, defaults | 10.1 / 13.8 / 14.3 | 3.9 / 4.4 / 6.5 | 10.8 / 18.1 / 26.2 |
| list, search with matches | 4.8 / 9.7 / 10.8 | 15.5 / 19.2 / 20.6 | 91.7 / 103.5 / 104.5 |
| list, search with no matches | 2.6 / 3.2 / 3.4 | 16.4 / 17.5 / 18.1 | 170.1 / 186.7 / 203.2 |
| list, category + date filter | 1.6 / 2.7 / 3.0 | 2.4 / 3.3 / 3.4 | 13.4 / 17.4 / 32.3 |
| list, sort by amount | 1.5 / 2.6 / 3.0 | 3.4 / 4.2 / 5.6 | 20.8 / 23.7 / 25.1 |
| list, sort by source | 1.7 / 2.3 / 2.6 | 4.9 / 5.2 / 5.5 | 21.9 / 23.7 / 25.2 |
| list, last page | 1.5 / 2.6 / 3.2 | 5.4 / 5.7 / 7.2 | 60.1 / 67.1 / 79.0 |
| get by id | 0.8 / 1.5 / 2.3 | 1.8 / 2.3 / 2.7 | 3.2 / 13.1 / 13.4 |
| create | 1.4 / 2.4 / 2.7 | 2.3 / 3.3 / 3.6 | 5.5 / 6.6 / 8.2 |
| update | 1.5 / 2.6 / 3.0 | 1.7 / 2.0 / 2.6 | 4.2 / 13.2 / 21.4 |
| delete | 1.3 / 1.5 / 1.5 | 2.4 / 3.2 / 3.7 | 3.4 / 7.1 / 30.3 |

With 100 iterations over 10 users, each user makes only 10, so the max at 1k rows is mostly first-request
warm-up. Treat it as noise.

## Reading the results

- Get, create, update and delete stay in the low milliseconds at every size, even with 10 users.
- Everything that lists grows roughly in step with the table. Each list request also counts and sums every
  matching row for the pagination totals, `ILIKE '%term%'` search cannot use an index and scans the table,
  and deep pages pay for `OFFSET`.
- Search with no matches is the slowest: about 97 ms (one user) and 187 ms (ten users) at p99 with 100k rows.
- Ten users make the list endpoints about two to three times slower at 100k rows, which fits a shared CPU.
  Nothing failed, and every endpoint stayed under the 300 ms limit.
