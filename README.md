# Finance Management

## Development with Docker

The development stack runs the Rust/Axum backend, the Vite frontend, a PostgreSQL database and Jaeger (request traces) in Docker. Docker Compose and Docker Engine are required.

Start both applications (and the database) from the repository root:

```sh
docker compose up --build
```

Or start just one application. Starting the backend also starts its database:

```sh
docker compose up --build backend
docker compose up --build frontend
```

The same commands are available through scripts:

```powershell
./scripts/dev.ps1 up
./scripts/dev.ps1 backend
./scripts/dev.ps1 frontend
```

```sh
./scripts/dev.sh up
./scripts/dev.sh backend
./scripts/dev.sh frontend
```

The same-origin development site is at <http://localhost:8081>. The reverse proxy routes the frontend and its Vite hot-reload websocket to the Vite container, and `/api/*` and `/health` to the backend. The direct development ports remain available at <http://localhost:5173> (frontend) and <http://localhost:8080> (backend). The backend watcher recompiles and restarts the server when Rust source changes.

The local database is available on port `5433` with database `finance_db`, user `finance`, and password `finance_dev_password` (for development only). Income records are stored in PostgreSQL and the backend applies the schema on startup. The income screen supports create, edit, delete, search, category and date filters, sortable columns, and pagination; amounts are stored in cents and displayed in USD.

The API is available under `/api/incomes`: `GET` lists records (with `q`, `category`, `from`, `to`, `page`, `per_page`, `sort_by`, and `sort_order` query parameters); `POST` creates; `GET /api/incomes/:id` reads one; `PUT` updates; and `DELETE` removes a record. Use `amount_cents` in request bodies to avoid floating-point rounding.

The **Invoices** page (<http://localhost:8081/invoices>) records issued and received invoices with their partner, amount, issue and due dates, and payment status. It flags open invoices that are past due, shows the open and overdue totals, and links an issued invoice to the income that settled it. The API is `/api/invoices` with the same verbs as `/api/incomes`; the list accepts `q`, `direction`, `status`, `overdue`, `from`, `to`, `page`, `per_page`, `sort_by`, and `sort_order`, and returns `open_amount_cents` and `overdue_amount_cents` for the filtered set. A duplicate invoice number (regardless of case) returns `409`. The design is in [detailed_design.md](./detailed_design.md) (section 11).

Every backend request is traced. Open Jaeger at <http://localhost:16686>, choose the service `finance-management-backend`, and open a trace to see the whole flow of a request: the request span, the invoice handler, validation and each SQL statement, each with its duration. Every API response carries its trace id in the `x-trace-id` header, and every backend log line of a request shows the same `trace_id=…`, so you can look up the trace of a log line by its id. Tracing is on when `OTEL_EXPORTER_OTLP_ENDPOINT` is set, as in `compose.yaml`; see [detailed_design.md](./detailed_design.md) (section 11.5).

Stop the containers with `./scripts/dev.ps1 down` on PowerShell or `./scripts/dev.sh down` on macOS/Linux. To follow logs, use the `logs` action. The PostgreSQL data volume is retained when containers stop; remove it only when you want to reset local development data:

```sh
docker compose down --volumes
```

## Continuous integration

The GitHub Actions workflow in `.github/workflows/ci.yml` runs for every push, pull request, and manual dispatch. It checks Rust formatting and Clippy, runs backend tests and builds the release backend, runs frontend tests and builds the production frontend, runs the PostgreSQL database BDD tests against the project migration, and builds the Docker Compose stack before running the browser E2E suite.

The workflow checks out the public project submodules, uses disposable PostgreSQL databases, and tears down its Docker Compose stack after the browser tests.

## Local development

- Backend: from `backend`, run `cargo run` with `DATABASE_URL=postgresql://finance:finance_dev_password@localhost:5433/finance_db` and optionally `PORT` (defaults to `8080`) and `RUST_LOG` (defaults to `info`).
- Frontend: from `frontend`, run `npm ci`, then `npm run dev`.

The frontend dev server proxies `/api` requests to `http://localhost:8080` by default. Set `VITE_API_PROXY_TARGET` when the backend is hosted elsewhere. When using Docker Compose, use <http://localhost:8081> to serve the frontend and backend under the same origin; the direct ports are optional shortcuts.

If the income API returns `404` after updating the code, recreate the development containers so the backend routes and frontend proxy configuration are refreshed:

```sh
docker compose up --build --force-recreate backend frontend
```

## Backend and frontend tests

The backend unit tests and the frontend component tests do not require Docker or a running database.

Run the backend unit tests from the repository root:

```powershell
cargo test --manifest-path backend/Cargo.toml --lib
```

The backend API integration tests (`backend/tests`) run the HTTP application against PostgreSQL. Each test gets its own freshly migrated database, so the tests are isolated and run in parallel in about a second. Start the database with `docker compose up -d db`, then run every backend test:

```powershell
$env:DATABASE_URL = "postgres://finance:finance_dev_password@localhost:5433/finance_db"
cargo test --manifest-path backend/Cargo.toml --all-targets
Remove-Item Env:DATABASE_URL
```

CI runs the full backend suite against a PostgreSQL service container.

Run the frontend component tests:

```powershell
cd frontend
npm ci
npm test
```

`npm run test:coverage` also measures coverage (report in `frontend/coverage`) and fails when the invoices module drops below its thresholds.

The backend tests cover income input normalization and validation, listing filter and pagination constraints, sort-field allowlisting, and API error status mapping. The invoice tests cover input validation, status transitions, overdue detection, and error mapping at unit level, and CRUD, duplicate numbers, income links, filtering, pagination, totals, and audit events at API level. The frontend tests exercise create/edit/delete UI flows, amount validation, and search, category/date filtering, sorting, and pagination using a mocked API. The invoice page tests run against an in-memory fake backend and cover the form rules, the mark-paid action, overdue badges and totals, filters, sorting, pagination, and error handling. Use the E2E suite below to test the integrated application against PostgreSQL and a real browser.

## PostgreSQL database integration tests

The `db-integration` suite uses Cucumber/Gherkin and connects directly to PostgreSQL. It verifies the migrated income and invoice tables, their constraints and indexes, persisted insert/update/delete behavior, and rejection of invalid rows: non-positive amounts, and for invoices a due date before the issue date, a payment date that does not match the status, duplicate numbers in any letter case, and income links on received invoices. Tests insert records with unique `dbbdd-*` source and `invbdd-*` invoice number prefixes and remove only those records during cleanup.

Start the backend and its database from the repository root in one terminal. Backend startup applies the database migration:

```powershell
docker compose up --build backend
```

In another terminal, install the suite dependencies and run the scenarios:

```powershell
cd db-integration
npm ci
npm test
```

The default connection uses the local Compose database at `localhost:5433` and the development credentials in `compose.yaml`. Set `DB_TEST_DATABASE_URL` to use a dedicated test database, for example in PowerShell:

```powershell
$env:DB_TEST_DATABASE_URL = "postgres://finance:test_password@localhost:5433/finance_test_db"
npm test
Remove-Item Env:DB_TEST_DATABASE_URL
```

The selected database must already have the backend migration applied. Use a disposable or dedicated test database; do not point this suite at production.

## Gherkin end-to-end tests

The `e2e` suite uses Cucumber (Gherkin), Playwright, and PostgreSQL. It drives the app through the same-origin proxy, verifies the resulting database rows, and checks backend audit logs for create, update, and delete events. The scenarios also exercise search filtering, sorting, date filters, and pagination.

### Run without opening a browser (headless mode)

This is the default and recommended mode for normal local runs and CI.

1. Start the development stack in a terminal:

   ```sh
   docker compose up --build
   ```

2. In another terminal, install the E2E dependencies and Chromium once:

   ```sh
   cd e2e
   npm ci
   npx playwright install chromium
   ```

3. Run all Gherkin scenarios in headless mode:

   ```sh
   npm test
   ```

4. Or run just the income or the invoice feature:

   ```sh
   npm run test:income
   npm run test:invoice
   ```

### Run with a visible browser (headed mode)

Use headed mode when you want to watch the browser interactions while the tests run.

1. Start the stack as above.
2. Install dependencies if needed:

   ```sh
   cd e2e
   npm ci
   npx playwright install chromium
   ```

3. Run Playwright in headed mode:

   ```sh
   PWDEBUG=1 npm test
   ```

4. To run the income feature with the browser visible:

   ```sh
   PWDEBUG=1 npm run test:income
   ```

   In PowerShell, set the environment variable before running the test:

   ```powershell
   $env:PWDEBUG = "1"
   npm run test:income
   Remove-Item Env:PWDEBUG
   ```

   To show the browser while running all scenarios, use `npm test` instead. The environment variable applies to commands in the current PowerShell session; remove it afterward to return to headless mode.

### Environment notes

The defaults expect the app at `http://localhost:8081` and the development database at `postgresql://finance:finance_dev_password@localhost:5433/finance_db`.
Override these with `E2E_BASE_URL` and `E2E_DATABASE_URL` when using a dedicated test stack/database. Scenarios create uniquely prefixed `bdd-*` incomes and `invbdd-e2e-*` invoices and remove only those records during cleanup. Run against a disposable or dedicated test database, not production. Backend log assertions read `docker compose logs backend`, so run the test command from this repository's `e2e` directory while the Compose stack is available.

The Gherkin scenarios are in [e2e/features/income.feature](./e2e/features/income.feature) and [e2e/features/invoice.feature](./e2e/features/invoice.feature); their Playwright, PostgreSQL, and Docker log steps are in [e2e/features/step_definitions](./e2e/features/step_definitions).

## Performance tests

The invoice API load tests use [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) against the running Compose stack. The script seeds 1,000, 10,000 and 100,000 `perf-*` invoices in turn, runs the scenarios PT-01 to PT-06 from [plan/feature_invoices.md](./plan/feature_invoices.md) with their thresholds, and removes the test invoices at the end. It needs Bash (Git Bash on Windows), Docker and Node.js:

```sh
docker compose up --build --detach
performance/invoices/run.sh
```

The tests call the backend directly on port `8080`, because the targets are set for the API. Set `DURATION` (default `30s`) for shorter runs, and see the top of the script for the other settings. The results are in `performance/invoices/results`. On GitHub, run the **Performance tests** workflow manually; it does not run on every push, so it never slows down CI.
