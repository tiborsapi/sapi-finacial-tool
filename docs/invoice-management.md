# Invoice management feature

Invoice management tracks payment obligations separately from expenses. An invoice may optionally reference a transaction, but it can also be created before the related expense exists.

## Component requirements

| Component | Responsibility | Contract |
|---|---|---|
| Invoice page | List, filter, create, edit, delete, and mark invoices paid | React route `/invoices` |
| Invoice API client | Serialize invoice input and normalize API errors | `frontend/src/invoiceApi.ts` |
| Invoice API | Validate input, calculate effective status, persist records | `/api/invoices` |
| Invoice database | Enforce positive amounts and valid date ranges | `invoices` table |
| Integration tests | Verify schema, constraints, and persistence | `db-integration/features/invoice_database.feature` |
| E2E tests | Verify real user workflows through the browser | `e2e/features/invoice.feature` |

## Status rules

- `open`: unpaid and due today or later.
- `overdue`: stored status is `open` and `due_on` is before the current date.
- `paid`: explicitly marked paid by the user.

`overdue` is derived in API queries and is never stored.

## API

- `GET /api/invoices?page=1&per_page=10&status=open|paid|overdue`
- `POST /api/invoices`
- `GET /api/invoices/:id`
- `PUT /api/invoices/:id`
- `PATCH /api/invoices/:id/status` with `{ "status": "open" | "paid" }`
- `DELETE /api/invoices/:id`

Money is represented as integer cents. Dates use ISO `YYYY-MM-DD` strings.
