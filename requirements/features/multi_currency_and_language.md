# Feature: multiple currencies and language selection

| | |
|---|---|
| Status | Proposed (documentation only, nothing is implemented yet) |
| Date | 2026-12-06 |
| Extends | `requirements/user_requirements/initial_user_requirements.md` (UR-01..UR-10), `requirements/technical_requirements/technical_requirements.md` (FR-01..FR-10, NFR-01..NFR-07) |
| Affects | frontend, backend, database, e2e and database-integration tests |

## 1. Description

Today the application assumes one currency and one language. Every amount is shown as US dollars, and every label, message and date is hard-coded in English.

This feature lets the user:

1. **Record each transaction in its own currency.** A salary can be entered in EUR and a freelance payment in HUF, and each one keeps the amount that was really paid.
2. **See everything in one display currency.** Totals and summaries are converted to the currency the user picks, so records in different currencies can be compared and added up.
3. **Use the application in their own language.** The first supported languages are English and Hungarian. Dates, numbers and money are formatted the way that language expects.

The user chooses the language and the display currency from the top bar. Both choices are remembered in the browser.

### Why it matters

- A person who is paid in one currency and spends in another cannot get a correct total today.
- The interface language is a barrier for users who are not comfortable in English.
- Both changes touch every screen. Doing them before more features are added (expenses, reports) is cheaper than retrofitting them later.

### Current state (what has to change)

| Area | Today | Where |
|---|---|---|
| Currency | USD only, hard-coded in `Intl.NumberFormat('en-US', { currency: 'USD' })` | `frontend/src/App.tsx` (`formatMoney`) |
| Amount storage | `amount_cents BIGINT`, no currency column | `backend/migrations/0001_create_incomes.sql` |
| Totals | `SUM(amount_cents)` over all rows, which is wrong as soon as two currencies exist | `backend/src/api/incomes.rs` (`list_incomes`) |
| Language | English strings inside the components; `lang="en"` | `frontend/src/App.tsx`, `frontend/index.html` |
| Dates and numbers | Formatted with the `en-US` locale | `formatDate` in `App.tsx` |
| Amount input | Only `.` is accepted as a decimal separator | `amountToCents` in `App.tsx` |
| API errors | Free-form English text in `{ "error": "..." }` | `ApiError` in `incomes.rs` |

## 2. Scope

### In scope

- A currency on every income record, chosen from a fixed list of supported currencies.
- A display currency and converted totals, sorting and per-row converted amounts.
- Exchange rates: storage, lookup, automatic refresh and a manual override.
- English and Hungarian user interface, with a language switcher.
- Locale-aware formatting of money, numbers and dates.
- Translated validation and error messages.
- Migration of existing data (all existing records become USD, which is what they already mean).

### Out of scope

- Currencies that do not have exactly two minor-unit digits (JPY has 0, KWD has 3). The supported list is limited to two-digit currencies so the current integer-minor-unit model stays valid.
- Cryptocurrencies.
- Per-user accounts. Preferences are stored in the browser, because the MVP has no user model (see `FR-01`).
- Translating user-entered text (sources, notes). Only the application's own text is translated.
- Right-to-left languages.
- Translating the documentation or the database contents. Category values stay English in storage.
- Exchange-rate history charts and gain/loss on currency movement.

## 3. Requirements

Numbering continues the existing sequences.

### 3.1 User requirements

| ID | Requirement | Acceptance criteria |
|---|---|---|
| UR-11 | The user can record each transaction in a currency of their choice. | **Given** the add-income form, **when** the user picks EUR and enters 2000.00, **then** the record is saved as 2000.00 EUR and listed as `€2,000.00` regardless of the display currency. |
| UR-12 | The user can choose one display currency and see totals and summaries converted to it. | **Given** one USD and one EUR record, **when** the display currency is HUF, **then** the total card shows the sum of both converted to HUF, and each row not in HUF also shows its converted amount. |
| UR-13 | Conversion uses reliable, dated exchange rates, and the user is told when a conversion is not possible. | **Given** a record in a currency without a usable rate, **then** it is excluded from the total, the total is marked incomplete, and the user sees a notice. |
| UR-14 | The user can switch the interface language between English and Hungarian at any time. | **When** the user selects Hungarian, **then** all application text (navigation, labels, buttons, messages, empty states, validation errors) appears in Hungarian without reloading the page or losing the current filters. |
| UR-15 | Numbers, money and dates follow the conventions of the selected language. | In Hungarian a value shows as `1 234,50 Ft` and a date as `2026. dec. 1.`; in English as `$1,234.50` and `Dec 1, 2026`. |
| UR-16 | The language and display-currency choices persist between visits. | **When** the user reloads the page or returns later in the same browser, **then** the same language and display currency are active. |

### 3.2 Functional requirements

| ID | Requirement | Traces to |
|---|---|---|
| FR-11 | Every income has a `currency` (ISO 4217 code). The API validates it against the supported list and rejects unknown codes with a 422. If the field is omitted on create or update, it defaults to `USD` so existing clients keep working. | UR-11 |
| FR-12 | `GET /api/currencies` returns the supported currencies (code, name, symbol, minor-unit digits) and the default display currency. | UR-11, UR-12 |
| FR-13 | The backend stores dated exchange rates and finds the rate to use for a given currency and date. | UR-13 |
| FR-14 | `GET /api/incomes` accepts `display_currency` and `currency`. It returns the total, per-row converted amounts and an `incomplete` flag in the display currency. Sorting by amount uses the converted amount. | UR-12, UR-13 |
| FR-15 | The backend refreshes rates automatically from an external provider and also accepts manual rates. A provider outage never blocks normal use. | UR-13 |
| FR-16 | API errors carry a stable machine-readable `code` next to the existing English `error` text, so the frontend can translate them. | UR-14 |
| FR-17 | The frontend has a typed translation dictionary per language, a language switcher in the top bar, and sets `<html lang>` and the page title to match. | UR-14, UR-16 |
| FR-18 | The frontend formats money, numbers and dates with the selected locale, and accepts both `.` and `,` as the decimal separator in the amount field. | UR-15 |
| FR-19 | The display currency and language are stored in `localStorage` and restored on start-up. | UR-16 |

### 3.3 Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-08 | **Accuracy.** Money is never handled as floating point. Amounts are integer minor units, rates are `NUMERIC`, and the rounding rule is fixed (section 6.3). |
| NFR-09 | **Resilience.** If the rate provider is unreachable, the application keeps working with the last stored rates. Failures are logged, not shown as errors on every page. |
| NFR-10 | **Maintainability.** A missing translation key in any language fails the build or the tests. Adding a third language needs one new dictionary file and no component changes. |
| NFR-11 | **Privacy.** Requests to the rate provider contain only currency codes and dates, never transaction data. |
| NFR-12 | **Compatibility.** Existing records, the existing API calls and the existing tests keep working; English stays the default language. |

## 4. User experience

All screens exist today. Only the changed parts are shown.

### 4.1 Top bar

```
 Workspace / Income                         Language [ EN ▾ ]   Show in [ USD ▾ ]   (Y)
```

- **Language** offers `English` and `Magyar`. The first visit picks Hungarian when the browser language starts with `hu`, otherwise English.
- **Show in** lists the supported currencies. It only changes how totals and converted amounts are displayed. It never edits stored data.

### 4.2 Income list

Display currency is USD. The EUR row shows its original amount and, below it, the converted amount.

```
 SOURCE              CATEGORY      DATE           AMOUNT
 Monthly salary      Salary        Dec 1, 2026    +€2,000.00
                                                  ≈ $2,148.20
 Freelance project   Freelance     Nov 28, 2026   +$750.00
```

The same screen in Hungarian with the display currency HUF:

```
 FORRÁS              KATEGÓRIA     DÁTUM          ÖSSZEG
 Havi fizetés        Fizetés       2026. dec. 1.  +2 000,00 €
                                                  ≈ 788 350,00 Ft
 Szabadúszó projekt  Szabadúszó    2026. nov. 28. +750,00 $
                                                  ≈ 275 236,20 Ft
```

The figures in these mock-ups are illustrative (1 EUR = 1.0741 USD = 394.175 HUF). Rules:

- The original amount is always the main figure and is never hidden.
- The converted line appears only when the record's currency differs from the display currency.
- Category and sort labels are translated; the stored category value stays English (for example `Salary`).

### 4.3 Summary card

```
 TOTAL INCOME                              ┌─────────────────────────────────────┐
 $2,898.20                                 │ ⚠ 1 record could not be converted   │
 Converted to USD · rates of Dec 5, 2026   │   (no rate for RON). Total is       │
                                           │   incomplete.                       │
                                           └─────────────────────────────────────┘
```

The warning appears only when `incomplete` is true. The rates date tells the user how fresh the conversion is.

### 4.4 Add / edit form

```
 ┌ Add income ────────────────────────────────┐
 │ Source    [ Monthly salary               ] │
 │ Amount    [ 2000.00        ] [ EUR ▾ ]     │
 │ Category  [ Salary ▾ ]                     │
 │ Received on [ 2026-12-01 ]                 │
 │ Note      [                              ] │
 │                       [Cancel] [Add income]│
 └────────────────────────────────────────────┘
```

- The currency selector defaults to the current display currency.
- The amount field accepts `2000.50` and `2000,50`. Thousands separators are rejected with a clear message.
- The browser's native date picker follows the browser language, not the application language. This is a known limitation.

### 4.5 Empty, loading and error states

All existing states keep their behaviour and gain translations. A failed language or currency load falls back to English and USD.

## 5. Architecture overview

```mermaid
flowchart LR
  subgraph Browser
    UI[React UI] --> I18N[i18next<br/>en / hu dictionaries]
    UI --> PREF[(localStorage<br/>language, display currency)]
  end
  UI -- "/api/incomes?display_currency=HUF" --> API[Axum API]
  API --> DB[(PostgreSQL<br/>incomes + currency<br/>exchange_rates)]
  JOB[Rate refresh job] --> DB
  JOB -- "currency codes + dates only" --> PROV[Rate provider]
```

Conversion happens in the backend, at read time. The frontend only formats what the API returns, so the totals, the sorting and the pagination always agree.

### Why convert at read time and not at save time

| Option | Result |
|---|---|
| Convert when saving and store the converted amount | The stored value depends on the rate of one moment. Changing the display currency would need re-conversion anyway, and a rate correction could never be applied. |
| **Convert when reading (chosen)** | The original amount stays the single source of truth. Any display currency works, and corrected or backfilled rates apply immediately. |

## 6. Detailed design

### 6.1 Data model

Migration `0002_add_currency_and_rates.sql`:

```sql
ALTER TABLE incomes
    ADD COLUMN IF NOT EXISTS currency CHAR(3) NOT NULL DEFAULT 'USD'
    CHECK (currency ~ '^[A-Z]{3}$');

CREATE INDEX IF NOT EXISTS incomes_currency_idx ON incomes (currency);

CREATE TABLE IF NOT EXISTS exchange_rates (
    rate_date  DATE          NOT NULL,
    currency   CHAR(3)       NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    rate       NUMERIC(18,8) NOT NULL CHECK (rate > 0),
    source     VARCHAR(32)   NOT NULL,          -- 'provider' or 'manual'
    created_at TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    PRIMARY KEY (rate_date, currency)
);

CREATE INDEX IF NOT EXISTS exchange_rates_lookup_idx
    ON exchange_rates (currency, rate_date DESC);
```

- `amount_cents` keeps its name. It now means "minor units of `currency`". Renaming it would break the API, the tests and the database-integration scenarios for no functional gain.
- Existing rows get `USD` from the default, which preserves their current meaning exactly.
- Migrations are currently registered by hand in `backend/src/db/mod.rs`. The new file must be added there, and that list should become a slice so a forgotten migration is easier to spot.

### 6.2 Supported currencies

Initial list, all with two minor-unit digits: `USD`, `EUR`, `GBP`, `CHF`, `HUF`, `RON`.

The list lives in one Rust constant (code, name, symbol). It is exposed by `GET /api/currencies` so the frontend never keeps its own copy. Adding a currency means adding one line, provided it has two minor-unit digits and the rate provider publishes it.

### 6.3 Conversion rules

Rates are stored against a **pivot currency, EUR** (`1 EUR = rate × currency`). EUR itself has an implicit rate of 1. The pivot matches the European Central Bank reference rates that the planned provider publishes.

```
converted_minor_units = ROUND( amount_minor_units × rate[to] / rate[from] )
```

Rules:

1. **Rate selection:** use the rate with the greatest `rate_date` that is on or before the record's date. Reference rates are published on business days only, so a Saturday record uses Friday's rate. If the record is dated in the future, use the latest available rate.
2. **Staleness limit:** a rate older than 7 days relative to the record date counts as "missing". This stops a record from silently using a months-old rate.
3. **Rounding:** each record is converted and rounded to a whole minor unit **individually**, half away from zero (PostgreSQL `ROUND` on `NUMERIC`). Totals are the sum of the already-rounded values, so the total always equals the sum of the converted amounts the user can see.
4. **Same currency:** if the record's currency equals the display currency, the amount is returned unchanged and no rate is needed.
5. **Missing rate:** the record is left out of the total, its `converted_amount_cents` is `null`, and the response sets `incomplete: true`.

Conversion is done in SQL with a `LATERAL` lookup of the two rates per row, so the total, the sorting and the pagination run in the database over the whole filtered set, as they do today.

### 6.4 API changes

All existing parameters and fields remain. New or changed items:

**`GET /api/currencies`**

```json
{
  "default": "USD",
  "currencies": [
    { "code": "EUR", "name": "Euro", "symbol": "€", "minor_units": 2 }
  ]
}
```

**Income resource** gains `currency` (string, required in responses; optional in create/update requests, default `USD`).

**`GET /api/incomes`**

| New parameter | Meaning |
|---|---|
| `display_currency` | Currency for totals and converted amounts. Defaults to the server default (`DEFAULT_CURRENCY`, `USD`). |
| `currency` | Only return records stored in this currency. |

Changed response:

```json
{
  "data": [
    { "id": "…", "amount_cents": 200000, "currency": "EUR",
      "converted_amount_cents": 214820, "...": "…" }
  ],
  "pagination": { "...": "…" },
  "display_currency": "USD",
  "total_amount_cents": 289820,
  "incomplete": false,
  "rates_as_of": "2026-12-05"
}
```

- `total_amount_cents` is in `display_currency` (it was previously a plain sum).
- `converted_amount_cents` is `null` for a record without a usable rate.
- `sort_by=amount` sorts by the converted amount. Rows that cannot be converted sort last.
- `rates_as_of` is the newest rate date used for the page.

**`GET /api/exchange-rates?date=YYYY-MM-DD`** returns the rates in effect on a date.

**`PUT /api/exchange-rates`** upserts one manual rate (`{ "date", "currency", "rate" }`, `source = 'manual'`). It is the offline fallback and gives the tests a deterministic way to set rates.

**`POST /api/exchange-rates/refresh`** triggers a provider refresh and returns how many rates were stored.

**Errors:** every error body becomes

```json
{ "error": "Amount must be greater than zero", "code": "AMOUNT_NOT_POSITIVE" }
```

`error` stays for compatibility and for people reading the API. `code` is what the frontend translates. Initial codes: `AMOUNT_NOT_POSITIVE`, `SOURCE_LENGTH`, `CATEGORY_INVALID`, `DESCRIPTION_TOO_LONG`, `CURRENCY_UNSUPPORTED`, `PAGE_INVALID`, `PAGE_SIZE_INVALID`, `SEARCH_TOO_LONG`, `DATE_RANGE_INVALID`, `SORT_INVALID`, `NOT_FOUND`, `INTERNAL`.

**Audit logs** gain a `currency` field (`income_created … currency=EUR`).

### 6.5 Rate provider and refresh

- **Provider (proposed):** a free ECB-based rates API such as Frankfurter, which needs no API key. The provider's URL is configuration (`EXCHANGE_RATE_PROVIDER_URL`), so it can be replaced. Its exact endpoints and terms must be confirmed before implementation (see open question 3).
- **Schedule:** a background task refreshes once at start-up when the newest stored rate is older than 24 hours, and then every 24 hours.
- **On-demand backfill:** when a record is saved with a date that has no usable rate, the backend tries to fetch rates for that date. A failure never blocks saving.
- **Switch:** `EXCHANGE_RATE_REFRESH=off` disables outbound calls. Tests and offline development use this together with `PUT /api/exchange-rates`.
- **Failure handling:** errors are logged at `warn`, the last stored rates stay in use, and the UI shows the "could not be converted" notice only for records that really lack a rate.
- **Privacy:** the outbound request contains currency codes and dates only (NFR-11).

### 6.6 Frontend internationalisation

New module `frontend/src/i18n/`:

| File | Content |
|---|---|
| `en.ts` | English dictionary, the source of truth for the key set. |
| `hu.ts` | Hungarian dictionary, typed as `Messages` so a missing or extra key is a compile error. |
| `index.ts` | Initialises i18next and lists the supported languages with their names and locales. |
| `format.ts` | Locale-aware money and date formatting and the amount parser. |

Decisions:

- **Library: `i18next` with `react-i18next` and `i18next-browser-languagedetector`.** It provides interpolation, plural forms, language detection and persistence, so none of these has to be written and maintained by hand. The dictionaries are TypeScript objects, which lets the compiler check that all languages have the same keys.
- **Formatting uses `Intl`:** `Intl.NumberFormat` for money and `Intl.DateTimeFormat` for dates. Plural forms ("1 record / 2 records") use the i18next `_one` / `_other` keys.
- **Interpolation:** `t('confirm.delete', { name })` with `{{name}}` placeholders. Strings are never built by concatenation, because word order differs between languages.
- **Categories:** the stored value stays English. The label is looked up as `category.<value>` (`category.Salary` → "Fizetés"). Filters and API calls keep sending the English value.
- **Errors:** the frontend looks up `errors.api.<code>` and falls back to the server's English `error` text, then to a generic message.
- **Side effects of switching:** `document.documentElement.lang` and `document.title` are updated, and the choice is stored under `finwell.language`.
- **Default language:** `hu` when `navigator.language` starts with `hu`, otherwise `en`.

### 6.7 Frontend currency handling

- New `useCurrencies()` loads `/api/currencies` once and caches it.
- The display currency lives in a small context next to the language and is stored under `finwell.displayCurrency`. Changing it re-requests the list with `display_currency=…` and keeps the filters and page.
- `amountToCents` is replaced by a locale-tolerant parser that accepts `,` or `.` as the decimal separator, up to two decimals, and rejects thousands separators. The API still receives integer minor units, so there is no locale ambiguity on the wire.
- The list renders `formatMoney(amount_cents, currency)` as the main figure and `≈ formatMoney(converted_amount_cents, display_currency)` underneath when the currencies differ.

### 6.8 Impact on existing code

| File | Change |
|---|---|
| `backend/src/api/incomes.rs` | `currency` in input and output, new query parameters, conversion SQL, error codes. |
| `backend/src/api/` | New modules `currencies.rs` and `exchange_rates.rs`. |
| `backend/src/main.rs`, `config/mod.rs` | Register the routes, new settings, start the refresh task. |
| `backend/Cargo.toml` | An HTTP client crate (for example `reqwest` with rustls) for the provider. |
| `backend/migrations/` | `0002_add_currency_and_rates.sql`. |
| `frontend/src/App.tsx` | Replace hard-coded strings and `formatMoney`/`formatDate`; add the language and currency selectors and the currency field. |
| `frontend/src/incomeApi.ts` | New fields, parameters and error codes. |
| `frontend/package.json` | Add `i18next`, `react-i18next` and `i18next-browser-languagedetector`. |
| `e2e/`, `db-integration/` | New scenarios (section 8); existing ones keep running in English. |

## 7. Implementation plan

The work is split into steps that each leave the application working and tested. Steps 1–2 can be one commit and steps 3–4 can be one commit if fewer commits are preferred.

| Step | Content | Result |
|---|---|---|
| 1 | Backend: migration, supported-currency list, `currency` on incomes, `GET /api/currencies`, error `code` field. | Incomes can be stored in any supported currency. |
| 2 | Backend: `exchange_rates` table, rate lookup, manual `PUT`, refresh job and provider client, conversion in `GET /api/incomes`. | Converted totals, sorting and the `incomplete` flag. |
| 3 | Frontend: i18n module, English and Hungarian dictionaries, language switcher, locale formatting, translated errors, comma-tolerant amount input. | The whole UI works in both languages. |
| 4 | Frontend: currency selector in the top bar and the form, converted amounts in the list and totals, incomplete-total notice. | The multi-currency UI. |
| 5 | Tests across layers, `traceability_matrix.csv` rows and an update of `detailed_design.md`. | Requirements are traceable and covered. |

## 8. Test plan

Identifiers continue the existing `BE-`, `FE-`, `DB-` and `E2E-` sequences.

| ID | Layer | What it verifies | Requirement |
|---|---|---|---|
| BE-06 | Backend unit | Currency validation: supported codes accepted, unknown, lower-case and empty codes rejected; default `USD` when omitted. | FR-11 |
| BE-07 | Backend unit | Conversion arithmetic: same currency unchanged, cross rate through EUR, rounding half away from zero, the sum of rounded values equals the total. | FR-14, NFR-08 |
| BE-08 | Backend unit | Rate selection: weekend uses Friday, future date uses the latest rate, a rate older than 7 days counts as missing. | FR-13 |
| BE-09 | Backend unit | Every `ApiError` carries a stable `code` and the right status. | FR-16 |
| BE-10 | Backend unit | Provider failure and `EXCHANGE_RATE_REFRESH=off` never fail a request. | FR-15, NFR-09 |
| DB-04 | Database integration | After the migration existing rows have `currency = 'USD'`; the check constraint rejects invalid codes. | FR-11 |
| DB-05 | Database integration | `exchange_rates` primary key, positive-rate constraint and lookup of the latest rate on or before a date. | FR-13 |
| FE-04 | Frontend component | English and Hungarian dictionaries have identical key sets (also enforced by the compiler). | FR-17, NFR-10 |
| FE-05 | Frontend component | Switching language updates the text, `<html lang>`, the page title, keeps filters, and survives a remount via `localStorage`. | UR-14, UR-16 |
| FE-06 | Frontend component | Money and dates are formatted per locale (`$1,234.50` vs `1 234,50 Ft`). | UR-15, FR-18 |
| FE-07 | Frontend component | The amount field accepts `12,50` and `12.50`, rejects `1.234,50`, and still sends integer minor units. | FR-18 |
| FE-08 | Frontend component | Currency selector in the form; converted line shown only for a different currency; incomplete notice shown when `incomplete` is true. | UR-11..UR-13 |
| E2E-05 | End to end | Add an income in EUR with a known manual rate; the original amount and the converted total are displayed. | UR-11, UR-12 |
| E2E-06 | End to end | Switch to Hungarian, see translated labels, reload, and the choice is kept. | UR-14, UR-16 |

Notes:

- Tests that need exchange rates set them through `PUT /api/exchange-rates` and run with the provider disabled, so they are deterministic and offline.
- The existing e2e and frontend tests assume English text and run with the English default, so they should pass unchanged. That is the compatibility check for NFR-12.

### Traceability (to be added to `traceability_matrix.csv` in step 5)

| Requirement | Design element | Tests |
|---|---|---|
| UR-11, FR-11, FR-12 | Currency column, supported list, `/api/currencies` | BE-06, DB-04, FE-08, E2E-05 |
| UR-12, UR-13, FR-13, FR-14, FR-15 | Rates table, conversion SQL, refresh job | BE-07, BE-08, BE-10, DB-05, FE-08, E2E-05 |
| UR-14, UR-16, FR-16, FR-17, FR-19 | Error codes, i18n provider, preferences | BE-09, FE-04, FE-05, E2E-06 |
| UR-15, FR-18 | `Intl` formatting, amount parser | FE-06, FE-07 |
| NFR-08 | Integer minor units, `NUMERIC` rates, rounding rule | BE-07 |
| NFR-09, NFR-11 | Provider failure handling, codes and dates only | BE-10 |
| NFR-10, NFR-12 | Typed dictionaries, English default and compatibility | FE-04, existing suites |

## 9. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Sorting by converted amount is more complex SQL and slower on large tables. | Slower list requests. | Indexes on `currency` and `(currency, rate_date)`; measure with a seeded data set before and after. |
| The rate provider changes or disappears. | No fresh rates. | Provider URL is configuration; last stored rates stay in use; manual rates are possible. |
| Hungarian text is longer and may break layouts (buttons, table headers, the sidebar). | Visual regressions. | Review every screen in both languages, including narrow widths. |
| Rates or conversion mistakes mislead the user about their money. | Loss of trust. | Always show the original amount, show the rates date, mark incomplete totals, and unit-test the arithmetic. |
| Changing `total_amount_cents` semantics. | Any client that assumed a plain sum is affected. | The field keeps its name and, with a single currency, its value; document the change in the API notes. |
| The application has no authentication, so anyone with access can edit rates. | Wrong conversions. | Acceptable for the single-user MVP; revisit when authentication (`FR-01`) is added. |

## 10. Open questions

These need a decision before step 1 starts. Defaults are proposed so work can proceed if nothing else is decided.

| # | Question | Proposed default |
|---|---|---|
| 1 | Which currencies should be supported first? | USD, EUR, GBP, CHF, HUF, RON |
| 2 | Which languages besides English? Romanian is a natural third candidate for a Sapientia project. | English and Hungarian |
| 3 | Which rate provider, and is an outbound call from the backend acceptable (for example in the deployment environment)? | ECB-based Frankfurter, with the manual `PUT` as the fallback |
| 4 | Should a record convert at the rate of its own date or at today's rate? | The rate of the record's date (section 6.3) |
| 5 | Should the display currency be stored in the browser or on the server? | The browser, until user accounts exist |
