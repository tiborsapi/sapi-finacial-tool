# Feature: recurring transactions

| | |
|---|---|
| Status | Proposed (documentation only, nothing is implemented yet) |
| Date | 2026-12-14 |
| Extends | `requirements/user_requirements/initial_user_requirements.md` (UR-01..UR-10), `requirements/technical_requirements/technical_requirements.md` (FR-01..FR-10, NFR-01..NFR-07), and `requirements/features/multi_currency_and_language.md` where currency fields are available |
| Affects | frontend, backend, database, database-integration and E2E tests |

## 1. Description

Recurring transactions let a user define an income or expense once and have the application create an ordinary transaction for each scheduled occurrence. Examples include monthly salary, rent, subscriptions, and annual insurance.

The user manages a schedule containing the transaction details, first occurrence date, recurrence interval, and optional end date. An active schedule automatically generates due transactions. Generated transactions remain normal, independently editable records in the existing transaction lists.

### Why it matters

- Regular income and expenses otherwise have to be entered repeatedly.
- Missing a recurring cost can make summaries and budgets inaccurate.
- A schedule makes future transactions predictable while retaining a clear record of each actual occurrence.

## 2. Scope

### In scope

- Schedules for income and expense transactions.
- Daily, weekly, monthly, and yearly recurrence with a positive interval (for example, every two weeks).
- A first occurrence date and optional inclusive end date.
- Automatic creation of ordinary transaction records for due occurrences.
- Creating, listing, editing, pausing, resuming, and cancelling schedules.
- Catch-up of occurrences missed while the application was unavailable.
- A visible link between each generated transaction and its schedule/occurrence.
- Reuse of the transaction's existing amount, currency, category, description, and validation rules.

### Out of scope

- Initiating bank transfers, card payments, or direct debits.
- Reminder-only schedules, email or push notifications.
- Forecasting transactions that have not yet been generated.
- Automatically changing a schedule based on bank activity.
- Editing or deleting already-generated transactions when the schedule is changed or cancelled.
- Per-user ownership and time-zone preferences; the current product requirements describe a single-user application.

## 3. Requirements

Requirement IDs continue the sequences in the existing feature specifications.

### 3.1 User requirements

| ID | Requirement | Acceptance criteria |
|---|---|---|
| UR-17 | The user can define an income or expense schedule with transaction details, a first occurrence date, a recurrence unit and interval, and an optional end date. | **Given** valid schedule details, **when** the user saves the schedule, **then** it is stored as active and its next occurrence is shown. Invalid amounts, dates, intervals, or transaction types are rejected with actionable feedback. |
| UR-18 | The application automatically creates a normal transaction for every due occurrence of an active schedule. | **Given** an active schedule with one or more due occurrences, **when** the scheduler processes it, **then** one transaction per occurrence is persisted with the scheduled date and the schedule's transaction details. Reprocessing does not create duplicates. |
| UR-19 | The user can edit, pause, resume, or cancel a schedule without changing transactions already generated from it. | **Given** a schedule with generated transactions, **when** the user changes or cancels the schedule, **then** existing transactions remain unchanged and only eligible future occurrences are affected. |

### 3.2 Functional requirements

| ID | Requirement | User requirements |
|---|---|---|
| FR-20 | The API shall validate and persist recurring schedules, and allow the user to list and retrieve them. A schedule shall include its income/expense kind, positive amount in minor units, currency when supported, category, description, start date, recurrence unit and interval, optional end date, status, and next occurrence date. | UR-17 |
| FR-21 | A server-side scheduler shall create an ordinary transaction for every due occurrence of an active schedule. Generation shall use the scheduled occurrence date as the transaction date and shall be atomic and idempotent per schedule and occurrence date. | UR-18 |
| FR-22 | Recurrence dates shall be calculated from the original start-date anchor. Supported units are day, week, month, and year; the interval shall be a positive integer. The end date, when present, is inclusive. | UR-17, UR-18 |
| FR-23 | Editing a schedule shall affect only occurrences that have not been generated. Pausing shall stop generation; resuming shall continue at the next scheduled date after resumption without backfilling dates that fell within the paused period. Cancelling shall stop future generation without deleting generated transactions. | UR-19 |
| FR-24 | The scheduler shall catch up all due occurrences that were missed while an active schedule existed, including after application downtime, and shall not catch up occurrences that fell within a paused period. | UR-18, UR-19 |

### 3.3 Non-functional requirements

| ID | Requirement | Acceptance criteria |
|---|---|---|
| NFR-13 | **Reliability.** Processing the same schedule occurrence more than once shall never create duplicate transactions. | A database uniqueness constraint and a transaction boundary protect retries, concurrent workers, and restarts. |
| NFR-14 | **Financial consistency.** Generated transactions shall use the schedule's validated transaction details and preserve the original currency and integer minor-unit amount. | Tests verify generated values and date exactly match the schedule snapshot for that occurrence. |
| NFR-15 | **Recoverability.** Scheduler errors shall be observable and retryable; a failed occurrence shall not advance the schedule as if generation succeeded. | A failed transaction leaves the occurrence eligible for a later retry and emits an operational error. |

## 4. Scheduling and lifecycle rules

- Dates are calendar dates, not times of day. A generated transaction's date is the occurrence date, not the time the scheduler happened to run.
- The first occurrence is on `start_date`. New schedules must start today or in the future; creating a schedule does not backfill dates before it was created.
- The scheduler runs at application startup and at least once per day. For every active schedule it processes all due occurrences on or before the current application date, subject to the inclusive `end_date`.
- If the application is unavailable, due occurrences are caught up after it returns. A paused schedule is different: occurrences during the paused period are intentionally skipped.
- Monthly schedules retain the day-of-month from the original start date. If a month is shorter, the occurrence uses that month's last day; the original anchor is retained for later months (for example, a start on January 31 yields February 28/29 and then March 31).
- Yearly schedules retain the original month and day. A February 29 occurrence uses February 28 in non-leap years and returns to February 29 in leap years.
- Changing an amount, category, description, currency, or recurrence rule affects future occurrences only. Generated transactions are independent records and are not rewritten.
- Cancelling is non-destructive: it prevents future generation but preserves the schedule's history and all generated transactions.
- Generation is atomic for each occurrence. A unique `(schedule_id, occurrence_date)` key prevents duplicate generation, including if two scheduler runs overlap.
- The scheduler creates records in the application only. It never sends money or contacts a bank.

## 5. Proposed API and data design

The API uses the existing transaction validation and persistence boundaries. Exact route naming can be aligned with the backend's shared record API during implementation.

| Operation | Proposed route | Behavior |
|---|---|---|
| List schedules | `GET /api/recurring-transactions` | Return schedules, status, and next occurrence; support pagination. |
| Create schedule | `POST /api/recurring-transactions` | Validate and persist a schedule; return the saved schedule. |
| Read schedule | `GET /api/recurring-transactions/:id` | Return one schedule or `404`. |
| Edit schedule | `PUT /api/recurring-transactions/:id` | Update the schedule template and future recurrence only. |
| Pause/resume | `PATCH /api/recurring-transactions/:id/status` | Set status to `active` or `paused`. |
| Cancel | `DELETE /api/recurring-transactions/:id` | Cancel future generation; preserve generated transactions and audit history. |

The logical data model consists of:

- **Recurring schedule:** transaction kind, amount in minor units, currency, category, description, start date, recurrence unit and interval, optional end date, status, next occurrence, and audit timestamps.
- **Generated occurrence:** schedule ID, occurrence date, generated transaction ID, and creation timestamp. The schedule ID and occurrence date are unique together. The generated transaction also carries the schedule ID and occurrence date so the relationship is inspectable.

Store schedule and occurrence dates as database `DATE` values. Calculate the transaction insert, occurrence record, and advancement of `next_occurrence` in one database transaction. If any step fails, roll back the whole occurrence so the scheduler can retry it safely.

## 6. Implementation plan

| Step | Content | Result |
|---|---|---|
| 1 | Confirm the transaction API and currency contract; define schedule schema, status transitions, recurrence calculation, and migrations. | Stable schedule model and API contract. |
| 2 | Implement backend validation, schedule CRUD/status operations, and deterministic recurrence calculation. | Schedules can be created and managed safely. |
| 3 | Implement an idempotent scheduler with catch-up, pause handling, transaction boundaries, and operational logging. | Due occurrences become normal transactions and recover after restarts. |
| 4 | Add frontend schedule list/form and actions for edit, pause, resume, and cancel; show the next occurrence and link generated transactions to their schedule. | Users can manage schedules and understand generated records. |
| 5 | Add backend, database, frontend, and E2E tests; update `traceability_matrix.csv` coverage and `detailed_design.md`. | The feature is verifiable across layers. |

## 7. Test plan

These are planned test cases; they do not imply that the feature is implemented. Use an injected/fixed application date for deterministic recurrence tests rather than waiting for wall-clock time.

| ID | Layer | What it verifies | Requirement |
|---|---|---|---|
| BE-11 | Backend unit | Rejects invalid transaction kinds, non-positive amounts, unsupported currencies, invalid dates, unknown recurrence units, and non-positive intervals; calculates weekly, monthly, and yearly dates, including month-end and leap-year cases. | FR-20, FR-22 |
| BE-12 | Backend integration | Due active schedules create ordinary transactions with the occurrence date; repeated processing creates no duplicates; edits do not rewrite generated records. | FR-21, FR-23, NFR-13, NFR-14 |
| BE-13 | Backend integration | Missed active occurrences are caught up after downtime; paused occurrences are skipped; a failed insert remains retryable and does not advance the schedule. | FR-24, NFR-15 |
| DB-06 | Database integration | Schedule constraints, valid status values, date ordering, foreign keys, and uniqueness of `(schedule_id, occurrence_date)` are enforced. | FR-20, FR-21, NFR-13 |
| FE-09 | Frontend component | Create/edit form validation, next-occurrence display, pause/resume/cancel actions, and confirmation/error states. | UR-17, UR-19 |
| FE-10 | Frontend component | Schedule details and generated transactions are displayed consistently after reload; editing a schedule does not alter displayed history. | UR-18, UR-19 |
| E2E-07 | End to end | Create a schedule, reload the page, and verify its persisted status, recurrence details, and next occurrence. | UR-17 |
| E2E-08 | End to end | Process a due occurrence using a fixed test date and verify exactly one persisted transaction with the scheduled date and values. | UR-18, NFR-13, NFR-14 |

### Traceability

| Requirement | Design element | Tests |
|---|---|---|
| UR-17, FR-20, FR-22 | D-17 schedule form, API, validation, and recurrence calculation | BE-11, DB-06, FE-09, E2E-07 |
| UR-18, FR-21, FR-24, NFR-13..NFR-15 | D-18 scheduler, occurrence ledger, and atomic transaction processing | BE-12, BE-13, DB-06, E2E-08 |
| UR-19, FR-23 | D-17 schedule lifecycle and immutable generated history | BE-12, FE-09, FE-10 |

## 8. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| A retry or overlapping scheduler run creates a duplicate financial record. | Incorrect balances and loss of user trust. | Enforce a unique schedule/occurrence key and insert the occurrence and transaction atomically. |
| Month-end and leap-year calculations drift over time. | Incorrect dates for future transactions. | Calculate each date from the original start-date anchor and test short months and leap years. |
| A long application outage creates many overdue transactions at once. | Large catch-up workload and unexpected UI changes. | Process due occurrences in bounded batches, persist progress transactionally, and log failures for retry. |
| A user mistakes an automatically created record for a completed bank payment. | Incorrect expectations about money movement. | Label generated records as scheduled/recurring and state clearly that no payment is initiated. |
| The feature is implemented before expense records are supported. | Schedules cannot generate both required transaction kinds. | Depend on a transaction API that supports both income and expense records before enabling both schedule kinds. |
