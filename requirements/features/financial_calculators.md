# Feature: financial calculators

| | |
|---|---|
| Status | Proposed (documentation only, nothing is implemented yet) |
| Date | 2026-12-10 |
| Owner | Kantor Rolland |
| Branch | `feature/financial-calculators` in this repository, `backend` and `frontend` |
| Extends | `requirements/user_requirements/initial_user_requirements.md` (UR-01..UR-10), `requirements/features/multi_currency_and_language.md` (UR-11..UR-16, FR-11..FR-19, NFR-08..NFR-12) |
| Affects | frontend, backend, database, database-integration, e2e and performance tests |

## 1. Description

The application records what has already happened: money that came in. It does not help the user plan what comes next. This feature adds a **Calculators** page with two tools:

1. **Loan calculator.** For a loan amount, an annual interest rate and a term, it shows the monthly payment, the total amount repaid, the total interest and the full repayment schedule (one row per month). A calculation can be saved under a name, and the schedule of a saved loan can be downloaded as a CSV file.
2. **Borrowing capacity.** It estimates the largest monthly payment and the largest loan the user can take on, **based on the income already recorded in the application**. It takes the average monthly income of the last 3, 6 or 12 months, converts it to the loan currency with the stored exchange rates, and applies the debt-to-income limit of BNR Regulation 17/2012.

### Why it matters

- Taking a loan is one of the biggest financial decisions a private person plans. Today the user has to leave the application and use a bank's calculator, which does not know the user's real income.
- The borrowing capacity calculator turns the stored income data into a direct answer ("you can afford at most X per month"), which gives the existing records a new use.
- The limits banks in Romania apply are regulated: the maximum debt-to-income ratio is 40% of net income for RON loans and 45% for a first home; for loans in a foreign currency it is 20%, or 25% for a first home. Showing the user the rule the bank will use avoids unrealistic plans.

### Current state

| Area | Today |
|---|---|
| Planning tools | None. |
| Income data | Stored per record with its own currency; exchange rates are stored in `exchange_rates` (see the multi-currency feature). |
| Lending rules | Not represented anywhere. |

## 2. Scope

### In scope

- Loan calculator with an equal-instalment (annuity) schedule.
- Borrowing capacity from the average monthly income in the database. The limit follows from the loan currency (RON or foreign) and whether the loan is for a first home; the percentages are stored in the database.
- Saving, listing, opening and deleting loan calculations.
- CSV download of a saved loan's schedule.
- English and Hungarian text and locale-aware formatting, following the existing i18n setup.
- Any supported currency (USD, EUR, GBP, CHF, HUF, RON).

### Out of scope

- Loans with equal principal (decreasing instalments), grace periods, variable rates (ROBOR/IRCC changes) and early repayment.
- Bank fees, insurance and the annual percentage rate (DAE/THM).
- Side-by-side comparison of saved calculations.
- Expenses as an input to borrowing capacity (expenses are a separate feature; the user enters existing loan payments by hand).
- Inflation (see section 10, possible extensions).
- Any advice or guarantee that a bank will approve a loan. The page shows an estimate and says so.

## 3. Requirements

Numbering continues the sequences of the multi-currency feature.

### 3.1 User requirements

| ID | Requirement | Acceptance criteria |
|---|---|---|
| UR-17 | The user can calculate the monthly payment and the full repayment schedule of a loan. | **Given** 100,000.00 RON at 7.50% for 240 months, **then** the monthly payment, total repaid, total interest and 240 schedule rows are shown, and the last row ends with a balance of 0. |
| UR-18 | The user can see how much they can borrow based on the income recorded in the application. | **Given** incomes recorded in the last 6 months, **when** the user picks 6 months and a RON loan that is not for a first home, **then** the average monthly income, the 40% limit, the maximum monthly payment (limit minus existing payments) and the maximum loan amount are shown. |
| UR-19 | The user can save loan calculations and download their schedule. | **Given** a saved loan, **then** it is listed with its name and key figures, can be opened and deleted, and its schedule can be downloaded as a CSV file that opens correctly in Excel. |

### 3.2 Functional requirements

| ID | Requirement | Traces to |
|---|---|---|
| FR-20 | `POST /api/calculators/loan` takes `principal_cents`, `currency`, `annual_rate_bp` (basis points, 750 = 7.50%), `term_months` and an optional `start_date`, and returns the summary and the schedule. Invalid input is rejected with 422 and a stable error `code`. | UR-17 |
| FR-21 | `GET /api/calculators/borrowing-capacity` takes `months` (3, 6 or 12), `currency`, `first_home`, `existing_payments_cents`, `annual_rate_bp` and `term_months`. It reads the incomes of the last full calendar months, converts them to `currency` with the stored rates, and returns the average monthly income, the limit used, the maximum monthly payment, the maximum loan amount, the number of records used and an `incomplete` flag when an income could not be converted. | UR-18 |
| FR-22 | Lending limits are stored in a `lending_limits` table (loan currency group RON or foreign, first home or not, percentage) and listed by `GET /api/calculators/lending-limits`. The limit is chosen from the loan currency and `first_home`; no percentage is hard-coded. | UR-18 |
| FR-23 | Loan calculations can be saved (`POST /api/calculators/loans`), listed, opened and deleted. Only the inputs and the summary are stored; the schedule is recalculated from the inputs when it is needed. | UR-19 |
| FR-24 | `GET /api/calculators/loans/:id/schedule.csv` returns the schedule of a saved loan as CSV (UTF-8 with BOM, RFC 4180 quoting, protection against spreadsheet formula injection in the name). | UR-19 |
| FR-25 | The Calculators page has a tab per calculator and a list of saved loans, in English and Hungarian. | UR-17..UR-19 |

### 3.3 Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-13 | **Accuracy.** Money stays in integer minor units and rates in basis points; intermediate calculations use decimal arithmetic, not floating point (consistent with NFR-08). Each instalment is rounded to the minor unit and the last instalment absorbs the rounding difference, so the schedule always repays exactly the principal. |
| NFR-14 | **Performance.** A 360-month loan is calculated and returned in under 100 ms at the 95th percentile with 20 concurrent users; borrowing capacity stays under 200 ms at the 95th percentile with 100,000 income records. |
| NFR-15 | **Transparency.** Every result states the inputs and the limit it used. The borrowing capacity result says that it assumes the recorded incomes are net income and that it is an estimate, not a loan offer. |

## 4. User experience

- A new **Calculators** item in the sidebar opens a page with two tabs: *Loan* and *Borrowing capacity*.
- Each tab has a form on the left and the result on the right. The result appears when the user presses *Calculate*.
- The loan result shows three summary cards (monthly payment, total repaid, total interest) and the schedule table; *Save* asks for a name.
- The borrowing capacity tab shows the average income it found, how many months and records it used, the limit it applied, and a notice when some incomes could not be converted.
- *Saved loans* lists the saved items with name, key figures and date; each can be opened, deleted or downloaded as CSV.
- Validation errors appear next to the fields and are translated, using the error codes returned by the API.

## 5. Architecture overview

| Layer | Change |
|---|---|
| Database | New migration `0040_create_calculators.sql` with `lending_limits` and `saved_loans`. The number is chosen so it does not collide with other feature branches. |
| Backend | New module `src/api/calculators/`: pure calculation functions (`loan.rs`, `capacity.rs`), the CSV writer (`csv.rs`) and the HTTP handlers (`mod.rs`). It reuses the supported-currency list, the rate lookup and the error type of the multi-currency feature. |
| Frontend | New `Calculators` page and components, an API client `calculatorApi.ts`, and new keys in the English and Hungarian dictionaries. |
| Tests | Backend unit and HTTP integration tests, database BDD scenarios, Vitest tests, Gherkin/Playwright end-to-end scenarios and a k6 performance script. |

The calculations are pure functions with no database access, so they are tested by unit tests. The handlers only collect data (incomes, rates, limits), call those functions and store the inputs, so they are tested by integration tests against PostgreSQL.

**Why the backend calculates.** The formula could run in the browser, but the backend also needs it for saved loans and the CSV download. Keeping one implementation guarantees that the screen, the saved loan and the CSV always show the same numbers, and keeps money arithmetic in one place with decimal precision (NFR-13). Borrowing capacity has to run on the backend anyway, because it reads the incomes and exchange rates from the database.

**Why the schedule is not stored.** The schedule is fully determined by the inputs. Storing only the inputs avoids redundant data that could get out of sync, and the recalculation is fast (NFR-14).

## 6. Detailed design

### 6.1 Data model

```sql
CREATE TABLE IF NOT EXISTS lending_limits (
    currency_group VARCHAR(8)   NOT NULL CHECK (currency_group IN ('RON', 'FOREIGN')),
    first_home     BOOLEAN      NOT NULL,
    percent_bp     INTEGER      NOT NULL CHECK (percent_bp > 0 AND percent_bp <= 10000),
    description    VARCHAR(200) NOT NULL,
    PRIMARY KEY (currency_group, first_home)
);
-- Seeded with RON/false 40%, RON/true 45%, FOREIGN/false 20%, FOREIGN/true 25%.

CREATE TABLE IF NOT EXISTS saved_loans (
    id                UUID PRIMARY KEY,
    name              VARCHAR(120) NOT NULL CHECK (char_length(trim(name)) > 0),
    currency          CHAR(3)      NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    principal_cents   BIGINT       NOT NULL CHECK (principal_cents > 0),
    annual_rate_bp    INTEGER      NOT NULL CHECK (annual_rate_bp >= 0 AND annual_rate_bp <= 10000),
    term_months       INTEGER      NOT NULL CHECK (term_months BETWEEN 1 AND 600),
    start_date        DATE         NOT NULL,
    monthly_payment_cents BIGINT   NOT NULL,
    total_interest_cents  BIGINT   NOT NULL,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
```

### 6.2 Calculation rules

- **Annuity payment:** `M = P · r / (1 − (1 + r)^−n)`, where `r` is the monthly rate (`annual_rate_bp / 10000 / 12`). With a 0% rate, `M = P / n`.
- **Schedule:** for each month, interest = balance · r rounded half away from zero to the minor unit; principal = payment − interest; the last row pays the remaining balance exactly.
- **Due dates:** monthly from `start_date`; a day that does not exist in a month moves to the last day of that month (31 January → 28/29 February).
- **Limit:** RON loans use the `RON` group, every other currency the `FOREIGN` group; `first_home` picks the row.
- **Borrowing capacity:**
  - average income = sum of converted incomes in the last `months` full calendar months (the current month excluded) / `months`; months without income count as zero;
  - maximum payment = average income · limit − existing payments (never below zero);
  - maximum loan = present value of that payment: `P = M · (1 − (1 + r)^−n) / r`, or `M · n` with a 0% rate.

### 6.3 API

| Method and path | Purpose |
|---|---|
| `POST /api/calculators/loan` | Calculate a loan and its schedule (nothing stored). |
| `GET /api/calculators/borrowing-capacity` | Borrowing capacity from stored incomes. |
| `GET /api/calculators/lending-limits` | List the lending limits. |
| `POST /api/calculators/loans` | Save a loan calculation. |
| `GET /api/calculators/loans` | List saved loans. |
| `GET /api/calculators/loans/:id` | Open a saved loan with its recalculated schedule. |
| `DELETE /api/calculators/loans/:id` | Delete a saved loan. |
| `GET /api/calculators/loans/:id/schedule.csv` | Download the schedule as CSV. |

Every save and delete is written to the backend log (`loan_saved`, `loan_deleted`), like the existing income audit events.

## 7. Implementation plan

| Step | Content | Result |
|---|---|---|
| 1 | Migration, lending limits seed, pure calculation functions and CSV writer with unit tests. | Correct and tested formulas. |
| 2 | Loan and borrowing capacity endpoints, integration tests against PostgreSQL. | Calculators usable through the API. |
| 3 | Saved loans and CSV download, integration tests. | Save and export through the API. |
| 4 | Frontend page, tabs, saved list, translations, Vitest tests. | Feature usable in the browser in both languages. |
| 5 | Database BDD, end-to-end scenarios, k6 performance script, CI, traceability matrix and `detailed_design.md`. | Requirements traced and covered on every layer. |

## 8. Test plan

Identifiers continue the existing sequences; performance tests start a new `PERF-` sequence.

| ID | Layer | What it verifies | Requirement |
|---|---|---|---|
| BE-11 | Backend unit | Annuity payment against known values; 0% rate; one-month loan; the schedule repays exactly the principal and ends at 0. | FR-20, NFR-13 |
| BE-12 | Backend unit | Rounding of each instalment and the last-instalment correction; due dates on the 29th–31st and across leap years. | FR-20, NFR-13 |
| BE-13 | Backend unit | Borrowing capacity: average with empty months, limit chosen from currency and first home, existing payments subtracted, never negative, present value with a 0% rate. | FR-21, FR-22 |
| BE-14 | Backend unit | CSV writer: header, quoting of commas, quotes and line breaks, formula-injection protection, BOM, accented characters. | FR-24 |
| BE-15 | Backend unit | Input validation and error codes for every endpoint. | FR-20..FR-24 |
| BE-16 | Backend integration (PostgreSQL) | Borrowing capacity reads the right incomes: month boundaries, other currencies converted with stored rates, `incomplete` when a rate is missing, limit read from the database. | FR-21, FR-22 |
| BE-17 | Backend integration (PostgreSQL) | Save, list, open and delete a loan; the opened schedule and the CSV match a fresh calculation from the stored inputs. | FR-23, FR-24 |
| DB-06 | Database integration | Table constraints (rate, term, name, currency checks), primary key and seed of the lending limits. | FR-22, FR-23 |
| FE-09 | Frontend unit | Amount and rate input parsing, result formatting per locale. | FR-25 |
| FE-10 | Frontend component | Each tab: validation messages, calculate, show results; save, open and delete in the list; both languages have the same keys. | FR-25 |
| E2E-07 | End to end | Record incomes, open Borrowing capacity; the average and the maximum payment match the recorded incomes. | UR-18 |
| E2E-08 | End to end | Calculate and save a loan, find it in the list, download the CSV and check its rows; the saved row is in the database and the audit log has `loan_saved`. | UR-17, UR-19 |
| PERF-01 | Performance (k6) | 360-month loan calculation with 20 virtual users; p95 limit from NFR-14. | NFR-14 |
| PERF-02 | Performance (k6) | Borrowing capacity with 1,000, 10,000 and 100,000 income records; result with the existing indexes and, if needed, with an added index on `(received_on, currency)`. | NFR-14 |

### Traceability (to be added to `traceability_matrix.csv` in step 5)

| Requirement | Design element | Tests |
|---|---|---|
| UR-17, FR-20 | Loan functions, loan endpoint | BE-11, BE-12, BE-15, E2E-08 |
| UR-18, FR-21, FR-22 | Capacity function, rate lookup, `lending_limits` | BE-13, BE-16, DB-06, E2E-07 |
| UR-19, FR-23, FR-24 | `saved_loans`, CSV writer | BE-14, BE-17, DB-06, E2E-08 |
| FR-25 | Calculators page, translations | FE-09, FE-10 |
| NFR-13 | Decimal arithmetic, rounding rule | BE-11, BE-12 |
| NFR-14 | Pure functions, indexes | PERF-01, PERF-02 |
| NFR-15 | Result texts and notices | FE-10, E2E-07 |

## 9. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Rounding errors make the schedule not add up. | Wrong figures, loss of trust. | Decimal arithmetic, fixed rounding rule, unit tests that sum every schedule. |
| Recorded incomes are gross, not net, or incomplete. | Borrowing capacity too high or too low. | The page says which months and how many records it used, and that it assumes net income (NFR-15). |
| BNR changes the limits. | Outdated results. | Limits live in the database; no code change needed. |
| Other open feature branches also add migrations and change `incomes` (expenses, archiving). | Merge conflicts or a broken capacity query. | Own migration number, read-only access to `incomes`, integration tests that run after rebasing on `master`. |
| The user reads the estimate as a loan offer. | Wrong decisions. | A visible notice on every borrowing capacity result (NFR-15). |

## 10. Open questions and possible extensions

### Open questions

| # | Question | Proposed default |
|---|---|---|
| 1 | Average over full calendar months or the last N×30 days? | Full calendar months, the current month excluded. |
| 2 | Should archived incomes (income archiving feature) count in borrowing capacity? | No, once that feature is merged. |
| 3 | Should loan rates be entered as a percentage with two decimals in the UI? | Yes; converted to basis points before sending. |

### Possible extensions

- **Inflation.** Money loses value over time, so the same amount is worth less in later years. A later iteration could take inflation into account, for example to show the real (inflation-adjusted) cost of a loan or the real value of the recorded incomes. This would need a price index time series per currency stored in the database. It is not part of this feature.
- Decreasing-instalment loans, variable rates and early repayment.
- Side-by-side comparison of saved loans.
- A savings calculator.