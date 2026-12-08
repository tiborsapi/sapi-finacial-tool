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
- Create, edit, delete, search, filter, sort, and paginate expense records (separate `expenses` table and `/api/expenses` routes sharing the income validation and listing code)
- Import Banca Transilvania PDF statements into income and expenses, with review, duplicate detection, deposits, history and revert (section 11)

### Outside the current implementation

- authentication and user accounts
- invoice management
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

The bank statement import adds its own tests to every layer; they are listed in section 11.7.

This layered approach validates the database contract separately from the API/browser flow, as well as end-to-end persistence and auditing.

## 10. Traceability overview

The requirement-to-design traceability for the implemented income subsystem is recorded in the CSV file `traceability_matrix.csv` in the repository root. It links:

- user requirements (
  UR-01 to UR-12)
- technical requirements (
  FR-xx, NFR-xx, TAR-xx, QR-xx)
- design elements (D-01 to D-08, and D-13 to D-19 for the bank statement import)
- tests and test status

This traceability matrix is the authoritative record tying specification, design, and verification evidence together.

## 11. Bank statement import (Banca Transilvania)

Requirements: UR-11, UR-12, FR-11 to FR-18, SPR-05. The reading and categorizing rules follow the specification "Reading and categorizing Banca Transilvania statement PDFs" step by step; this section describes how they are placed in the application.

### 11.1 Privacy boundary (D-19)

```
Browser (frontend)                              Local backend (Rust)          PostgreSQL
PDF bytes ─ pdf.js (bundled worker) → lines
  → parse (Steps 2–4) → party (Step 5)          GET  /api/imports/context ──→ learned_categories, deposit_ledger
  → categorize (Step 6) → deposits (Step 7)     POST /api/imports/duplicates → incomes / expenses
  → review screen (user decides)                POST /api/imports ─────────→ import_batches + rows (one transaction)
                                                GET  /api/imports, POST /api/imports/:id/revert, DELETE /api/imports/:id
                                                PATCH /api/bank-entries/:kind/:id/category
```

- The PDF is opened with pdf.js in the browser. Its worker is bundled by Vite and served from the same origin; no CDN or other host is contacted.
- The PDF bytes, the full detail text, the account holder and the password never leave the browser. The duplicate check sends only direction, date, amount, name and bank reference; the import sends only the fields that are saved.
- Backend log events (`bank_import_created`, `bank_import_reverted`, `bank_import_removed_from_history`, `bank_entry_recategorized`) carry ids and counts only.
- `*.pdf` is ignored by git everywhere except the generated, made-up test fixtures.

Parsing runs in TypeScript rather than Rust because the specification's rules rely on regular-expression lookarounds (for example `TIM(?!IS|ISOARA)`), which Rust's `regex` crate does not support. Keeping the rules byte-identical to the specification matters more than where they run, and running them in the browser is also what keeps the PDF on the device.

### 11.2 Statement reader (D-13) — `frontend/src/bankImport/`

| Module | Specification step | Responsibility |
|---|---|---|
| `pdfLines.ts` | Step 1 | Positioned text from every page, grouped into lines (y within 3 units), sorted by x; password required / wrong password errors. |
| `text.ts` | — | Amount and date formats, accent removal, cents. |
| `parse.ts` | Steps 2–4 | Debit/Credit columns from the header, day blocks, page-break continuation, the closed state after RULAJ ZI and the summary, holder and period, verification against RULAJ ZI and SOLD FINAL ZI. |
| `party.ts` | Step 5 | Name and note from the joined detail text. |
| `readStatement.ts` | all | The full pipeline producing review rows and the check result. |

### 11.3 Categorizer (D-14) — `categorize.ts`, `deposits.ts`

- Rule lists for money out and money in, applied in order (the order is part of the specification).
- Remembered choices: the exact key (`in=POPESCU MARIA`) and the loose key are looked up before any rule.
- Own-account transfers default to "don't import"; family transfers from the holder's surname are recognized.
- Deposits (Step 7): an opening and a cancellation are never imported; a maturity imports only its interest, using the opening in the same file or the deposit ledger from earlier imports; otherwise the user is asked how much was put in.
- Each bank category maps to one application category (for example groceries and eating → Food, salary → Salary). The catalog exists in the frontend (for the review screen) and in the backend (`bank_import/catalog.rs`, authoritative); tests on both sides pin the same mapping.

### 11.4 Review screen (D-15) — `BankImportPage.tsx`, `review.ts`

- Check banner with the three messages of Step 4; rows of mismatched days have an amber edge.
- Summary cards: rows to import, money in, money out, already in the app.
- Filters: All, Needs a category (n), In, Out, Not imported.
- Changing a category changes every row with the same name and direction and says how many others changed; "Don't import" unticks the row.
- Deposit maturities with an unknown principal show a "You put in … lei" field.
- Imported rows on the income and expense pages show a "BT import" badge and lei, and offer only "Category".

### 11.5 Import API and schema (D-16) — `backend/src/api/bank_import/`, migration `0003_bank_import.sql`

- `import_batches`: one row per import with counts, totals, per-category totals and `reverted_at`.
- `learned_categories`: remembered choices (key, direction, bank category).
- `deposit_ledger`: money put into deposits, with the batch that opened and the batch that closed it.
- `incomes` and `expenses` gain `currency` (USD or RON), `origin` (manual or bt), `bank_ref`, `bank_category` and `import_batch_id`. A check constraint keeps a bank row tied to an import and a typed row free of bank fields; a unique partial index on `bank_ref` makes a double import impossible at the database level.
- The import is validated as a whole (one bad row rejects the batch) and written in one transaction.
- Typed entries keep their old behaviour (USD, manual). PUT on an imported entry returns 422 and DELETE returns 409.

### 11.6 Duplicates, history and revert (D-17, D-18)

- `duplicates.rs` matches in the specification's order: same bank reference; same direction, date, amount and name from a bank import; same direction, date and amount under another name (renamed to the statement's name); a typed entry ("you may have added this by hand"). Each existing entry matches at most one row, so two identical purchases on one day are both kept.
- Revert needs the body `{"confirm":"REVERT"}`, works for 30 days (checked on the server), removes only that batch's bank entries, deletes ledger rows it created and reopens deposits it closed. A reverted batch can be removed from the history.
- Recategorizing an imported entry changes every bank entry with the same name in the same table and remembers the choice.

### 11.7 Tests

| ID | Layer | Location | Covers |
|---|---|---|---|
| FE-04 | Frontend unit | `src/bankImport/text.test.ts`, `parse.test.ts`, `party.test.ts` | Amount/date formats, every Step 3 rule and pitfall, verification, name and note extraction |
| FE-05 | Frontend unit | `src/bankImport/categorize.test.ts`, `deposits.test.ts` | Rule order, own/family transfers, remembered keys, deposits in one file and across files |
| FE-06 | Frontend integration | `src/bankImport/pdf.test.ts`, `readStatement.test.ts` | pdf.js on generated PDFs (line grouping, password none/wrong/right) and the specification's test files |
| FE-07 | Frontend unit | `src/bankImport/review.test.ts` | Check messages, category propagation, duplicates, totals, the import payload |
| FE-08 | Frontend component | `src/BankImportPage.test.tsx`, `src/BankRows.test.tsx` | Review screen, filters, password form, import, history and revert; lei, badge and recategorize on the records pages |
| BE-06 | Backend unit | `bank_import/catalog.rs`, `validate.rs`, `duplicates.rs` | Catalog mapping, validation limits, revert window, the four duplicate rules |
| BE-07 | Backend API integration | `bank_import/tests.rs` | Atomic import, duplicates endpoint, context, revert/lock/history, read-only bank rows, recategorize, currency totals |
| DB-04 | Database integration | `db-integration/features/bank_import_database.feature` | New tables and columns, defaults, check constraints, unique bank reference, foreign keys, migration re-run |
| E2E-06 | End to end | `e2e/features/bank_import.feature` | Import, re-import, password, deposits, recategorize, revert; no request leaves the machine, no PDF or password is sent, logs carry no names |

The test statements are made up and generated by `frontend/scripts/make-bt-fixtures.ts` (`npm run fixtures`); no real bank data is in the repository.
