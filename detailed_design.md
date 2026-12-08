# Finance Management Detailed Design

## 1. Purpose

This document defines the detailed design for the current Finance Management application, aligned to the requirements in the project repository and the implemented income-focused MVP. It describes the functional decomposition, system architecture, data model, API contracts, and the test traceability used to validate the design.

The design follows the architecture described in the project requirements and architecture documents, with the implemented scope focusing on income tracking, validation, filtering, sorting, pagination, and persistence.

## 2. Scope and implementation status

### In scope for the current implementation

- Create income records
- Edit income records
- Delete income records
- Search by source or description
- Filter by category and date range
- Sort by source, category, date, or amount
- Paginate income rows
- Persist records in PostgreSQL
- Validate incoming API payloads
- Log create, update, and delete audit events
- Manage issued and received invoices, their payment status and overdue state, and link issued invoices to incomes (section 11)

### Outside the current implementation

- authentication and user accounts
- expense tracking
- invoice attachments (PDF), VAT and multi-currency invoices
- multi-user access control
- monthly financial summary beyond the income dashboard
- advanced reporting and analytics

This is intentionally a subset of the broader product vision in the user requirements; the codebase implements the currently prioritized income workflow.

## 3. Design drivers and constraints

### Functional drivers

- user must be able to enter and manage income records quickly;
- the interface should reflect real income lifecycle operations;
- the backend should enforce validation before persisting data;
- filtered and sorted lists should remain consistent with the database state.

### Quality drivers

- reliability of create/update/delete operations;
- consistent validation rules on both client and server;
- maintainability through separation of UI and API responsibilities;
- easy testability via Cucumber, Vitest, and Rust unit tests.

### Constraints

- single-user MVP versus multi-user application;
- browser-based UI using React and Vite;
- Rust backend with Axum and SQLx;
- PostgreSQL in development and local integration stack;
- dev stack is containerized through Docker Compose.

## 4. System context

The system is structured as a three-tier application:

1. Presentation tier
   - React frontend using Vite
   - dashboard and modal form
   - client-side validation and formatting

2. Application tier
   - Rust/Axum API
   - income routes and validation logic
   - persistence and logging

3. Data tier
   - PostgreSQL database
   - incomes table for records and audit-friendly metadata

The frontend and backend are exposed via the same-origin proxy at http://localhost:8081 in the local environment, while the backend is also directly available at http://localhost:8080.

## 5. Detailed architecture

### 5.1 Frontend architecture

The frontend entry point is the React app in `frontend/src/App.tsx`.

Key responsibilities:

- render the dashboard shell and summary cards;
- manage filter state (`q`, `category`, `from`, `to`, `sort_by`, `sort_order`, `page`);
- trigger API requests through the `incomeApi` module;
- render the add/edit modal form;
- handle create, edit, and delete flows;
- show loading, empty, and error states.

Important elements:

- `DashboardPage` - contains list state, filters, pagination, search, and actions
- `IncomeForm` - handles data entry and validation for source, amount, category, date, and note
- `amountToCents` - converts user-entered decimal values to integer cents, preventing floating-point rounding issues
- `listIncomes` / `createIncome` / `updateIncome` / `deleteIncome` - central API client layer

### 5.2 Backend architecture

The backend implements REST endpoints in `backend/src/api/incomes.rs`.

Routes:

- `GET /api/incomes` - list, filter, sort, and paginate income records
- `POST /api/incomes` - create an income
- `GET /api/incomes/:id` - read a specific income
- `PUT /api/incomes/:id` - update an income
- `DELETE /api/incomes/:id` - delete an income

Key backend responsibilities:

- validate input values, string lengths, categories, page size, and date ordering;
- normalize string values and strip leading/trailing whitespace;
- map invalid inputs to structured 422 error responses;
- execute SQL queries against PostgreSQL with SQLx;
- compute totals and pagination metadata;
- log audit events using `tracing::info!`.

### 5.3 Data model

The application stores income records in a PostgreSQL table similar to:

- id
- amount_cents
- source
- category
- description
- received_on
- created_at
- updated_at

The implementation validates these values on server side and prepares consistent values for storage. The design supports future extension to a broader transaction model without changing the UI contract.

### 5.4 Observability and audit trail

The implemented backend logs events for operational confirmation:

- `income_created`
- `income_updated`
- `income_deleted`

These logs are used by the end-to-end tests to validate that the persistence flow not only updates the row, but also produces the expected activity record in the backend logs.

## 6. Detailed functional design

### 6.1 Create income flow

1. User clicks “Add income”.
2. `IncomeForm` opens in dialog mode.
3. User enters source, amount, category, received date, and optional note.
4. Client validates amount as positive and decimal-safe.
5. Frontend sends a POST request to `/api/incomes`.
6. Backend validates request body and category membership.
7. Backend inserts the row and returns the created record.
8. Frontend refreshes the list and closes the modal.

### 6.2 Update income flow

1. User clicks “Edit” for existing row.
2. Form is pre-populated with current data.
3. User changes source or amount and saves.
4. Frontend sends a PUT request to `/api/incomes/:id`.
5. Backend validates and updates the row.
6. Backend logs `income_updated`.
7. Frontend refreshes the record list.

### 6.3 Delete income flow

1. User clicks “Delete”.
2. Browser confirms deletion before proceeding.
3. Frontend calls `DELETE /api/incomes/:id`.
4. Backend removes the row and returns `204`.
5. Backend logs `income_deleted`.
6. UI refreshes or adjusts pagination if the removed row was the last record on the current page.

### 6.4 List, search, filter, sort, and pagination

The list endpoint accepts filtering and sorting parameters:

- `q` for textual search across source and description
- `category` for exact category match
- `from` and `to` for received date bounds
- `page` and `per_page` for pagination
- `sort_by` for `received_on`, `amount`, `source`, `category`, or `created_at`
- `sort_order` for `asc` or `desc`

The backend builds a dynamic WHERE clause and a dynamic ORDER BY statement. Pagination metadata is returned in the payload alongside the current records.

## 7. Design decisions and rationale

### 7.1 Why React + Vite?

The frontend uses React and Vite for fast development iteration, small component architecture, and straightforward integration with Playwright-based browser tests.

### 7.2 Why Rust + Axum?

Rust provides strong type safety, memory safety, and predictable runtime behavior. Axum is a lightweight and idiomatic web framework for API development, which fits the project’s technical requirements.

### 7.3 Why PostgreSQL?

PostgreSQL provides transactional safety, SQL validation, relational integrity, and a mature ecosystem for SQLx-based application development.

### 7.4 Why cents for money?

The frontend and backend use integer cents to avoid floating-point precision errors. This is essential when entering financial amounts such as 4200.50.

## 8. Security and reliability design

### Security controls

- server-side validation of all incoming values;
- strict category allowlist rather than arbitrary user input;
- input string trimming and length limits;
- API error responses that do not expose internal server details;
- no secret values are embedded in application logic; environment variables are used for local configuration.

### Reliability controls

- idempotent API flows through consistent update and delete semantics;
- database queries validate rows affected after delete and update;
- frontend refreshes state after successful mutation;
- pagination adjusts when records are removed from the current page;
- E2E tests validate the database row after mutation, not just the UI state.

## 9. Test strategy and validation

The project uses three complementary layers of validation:

1. Backend unit tests
   - income input normalization and invalid-field rejection
   - listing filter, date-range, and page-size constraints
   - sort-field allowlisting and API error status mapping

2. Frontend component tests
   - create, update, and delete flows through mocked fetch calls
   - amount validation before API submission
   - search, category/date filtering, sorting, and pagination state

3. Database integration tests
   - migrated PostgreSQL schema, check constraint, and lookup indexes
   - persisted insert/update/delete operations
   - rejection of invalid amounts by the database

4. End-to-end browser tests
   - real browser navigation through the app
   - database verification and backend log verification

This layered approach validates the database contract separately from the API/browser flow, as well as end-to-end persistence and auditing.

## 10. Traceability overview

The requirement-to-design traceability for the implemented income subsystem is recorded in the CSV file `traceability_matrix.csv` in the repository root. It links:

- user requirements (
  UR-01 to UR-10)
- technical requirements (
  FR-xx, NFR-xx, TAR-xx, QR-xx)
- design elements (D-01 to D-12; D-11 is the invoice subsystem)
- tests and test status

This traceability matrix is the authoritative record tying specification, design, and verification evidence together.

## 11. Invoice subsystem

Requirements: UR-05 and FR-05 (invoices linked to transactions), with UR-02, UR-06, UR-10 and NFR-01/NFR-07. The feature proposal and full test plan are in `plan/feature_invoices.md`.

### 11.1 Data model

Migration `backend/migrations/0003_create_invoices.sql` creates the `invoices` table: `id`, `invoice_number`, `direction` (`issued` / `received`), `partner_name`, `amount_cents`, `issue_date`, `due_date`, `status` (`open` / `paid` / `cancelled`), `paid_on`, `description`, `income_id`, `created_at`, `updated_at`.

The business rules are enforced by the database as well as by the backend, so not even direct SQL can store an invalid invoice:

- `amount_cents > 0`; known `direction` and `status` values;
- `invoices_due_after_issue`: `due_date >= issue_date`;
- `invoices_paid_on_matches_status`: a paid invoice has a `paid_on` no earlier than its issue date, any other invoice has none;
- `invoices_income_only_when_issued`: only issued invoices can be linked to an income;
- `income_id REFERENCES incomes (id) ON DELETE SET NULL`: deleting the income keeps the invoice;
- a unique index on `LOWER(invoice_number)`, so `INV-1` and `inv-1` are the same number;
- lookup indexes on `(status, due_date)` for the overdue list, `issue_date DESC` and `income_id`.

An open invoice is **overdue** when its due date is before today's date on the server (UTC). The flag is computed on every read, never stored.

### 11.2 Backend

`backend/src/api/invoices/` is split by responsibility:

- `validation.rs` parses the raw request (`InvoiceInput`, `InvoiceFilters`) into validated types (`InvoiceDraft`, `ListQuery`), so the rest of the code cannot receive unchecked data. Sort columns come from an allowlist.
- `model.rs` holds the typed `Direction`, `InvoiceStatus` and `Settlement` (a payment date exists only for a paid invoice), the allowed status transitions (`open` → `paid` / `cancelled`; never back to `open`, never `cancelled` → `paid`) and `is_overdue`.
- `repository.rs` runs the parameterized SQL. A list takes two round trips: totals (`COUNT`, open and overdue sums over the whole filtered set) and one page. An update locks the row (`SELECT … FOR UPDATE`) in a transaction while it checks the status transition.
- `error.rs` maps errors to the `{ "error": … }` format: validation `422`, unknown id `404`, duplicate number (`23505`) `409`, missing income (`23503`) and check violations (`23514`) `422`.
- `mod.rs` holds the thin route handlers and the audit log: `invoice_created`, `invoice_updated`, `invoice_status_changed` (with `from` and `to`) and `invoice_deleted`.

### 11.3 Frontend

The **Invoices** page (`/invoices`, `frontend/src/invoices/`) shares the application shell (`AppShell.tsx`) with the income page:

- summary cards for the open and the overdue amount of the filtered invoices;
- a table with number, partner, direction, dates, a status badge (Open, Paid, Cancelled, or a red Overdue) and amount; sortable columns with `aria-sort`;
- search, direction and status filters, an "Overdue only" switch, an issue date range, and pagination;
- a form whose validation (`invoiceValidation.ts`) mirrors the backend rules. The payment date appears only for a paid invoice (today by default), and the linked income list only for an issued one. A `409` answer is shown under the invoice number field;
- a one-click "Mark paid" action and deletion with confirmation.

`http.ts` (request helper and `ApiError` with the HTTP status) and `format.ts` (money and date helpers) are shared by both pages.

### 11.4 Verification

| Layer | Where | What |
|---|---|---|
| Backend unit (UT-01..UT-09) | `backend/src/api/invoices/*.rs` | validation, transitions, overdue rule, error mapping |
| Backend unit (UT-12) | `backend/src/telemetry.rs` | `traceparent` parsing, request span names, server errors marked as failed |
| Backend module (MT-01, MT-02) | `backend/tests/invoices_api.rs`, `invoices_audit.rs` | every endpoint in-process against a fresh PostgreSQL database per test |
| Backend module (MT-06) | `backend/tests/invoices_tracing.rs` | the spans of each request, their nesting, the trace id header, joining a caller's trace, no invoice data in spans |
| Frontend unit and component (UT-10, UT-11, MT-03..MT-05) | `frontend/src/invoices/*.test.ts(x)` | form rules, API client, page flows against an in-memory fake backend |
| Database BDD (DB-INV-01..06) | `db-integration/features/invoice_database.feature` | schema, constraints, unique number, `ON DELETE SET NULL` |
| Browser E2E (E2E-INV-01..07) | `e2e/features/invoice.feature` | create, overdue flag and totals, mark paid, income link, delete, duplicate number; database and audit log checks; the trace of a save in Jaeger |
| Performance (PT-01..PT-06) | `performance/invoices/` | k6 load tests at 1k, 10k and 100k invoices, growth, and the query plan of the overdue list |

The unit, module, database and E2E tests run in the CI workflow. The invoice tests add only a few seconds to it. The performance tests take minutes, so they run on demand (`.github/workflows/performance.yml`).

### 11.5 Request tracing

TAR-05 asks for monitoring of API response times. Every backend request is recorded as one OpenTelemetry trace, so it can be looked up afterwards: which steps it went through, in which order, and how long each took.

- `backend/src/telemetry.rs` installs the subscriber. When `OTEL_EXPORTER_OTLP_ENDPOINT` is set, spans are batched and exported over OTLP/HTTP; without it nothing is exported (the CI unit and module tests run this way).
- The HTTP layer opens a server span per request, named after the matched route (`POST /api/invoices`, `PUT /api/invoices/:id`), with the method, route, path and response status. A `5xx` marks the span as failed. The query string is not recorded, because it can hold the search text.
- A W3C `traceparent` request header is honored, so a traced caller's trace continues in the backend.
- The response carries the trace id in `x-trace-id`. The same id is recorded on the request span, so every log line of the request, including the audit events, shows `trace_id=…`: a log line leads to its trace and back.
- The invoice handlers run in `invoices.*` spans, with child spans for validation and for each SQL statement (`SELECT invoices (totals)`, `INSERT invoices`, `BEGIN`, `SELECT invoices (for update)`, `UPDATE invoices`, `COMMIT`, …) carrying the OpenTelemetry database attributes. Statement parameters are not recorded, so amounts and partner names stay out of the traces.
- The Compose stack runs Jaeger (`jaegertracing/jaeger`, UI at <http://localhost:16686>) and exports every second. Jaeger keeps the traces in memory, so they are lost when its container restarts.

With tracing on, the performance targets of PT-01..PT-04 hold with the same results as without it.
