-- PT-06: the plans PostgreSQL uses for GET /api/invoices?overdue=true&per_page=20.
-- The statements are the backend's own (src/api/invoices/repository.rs), prepared with
-- the same parameters, so EXPLAIN shows the plan the API actually gets.

PREPARE overdue_totals(text, text, text, boolean, date, date, date) AS
SELECT COUNT(*),
       COALESCE(SUM(amount_cents) FILTER (WHERE status = 'open'), 0)::BIGINT,
       COALESCE(SUM(amount_cents) FILTER (WHERE status = 'open' AND due_date < $7), 0)::BIGINT
FROM invoices
WHERE ($1::text IS NULL OR invoice_number ILIKE $1 OR partner_name ILIKE $1)
  AND ($2::text IS NULL OR direction = $2)
  AND ($3::text IS NULL OR status = $3)
  AND ($5::date IS NULL OR issue_date >= $5)
  AND ($6::date IS NULL OR issue_date <= $6)
  AND (NOT $4 OR (status = 'open' AND due_date < $7));

PREPARE overdue_page(text, text, text, boolean, date, date, date, bigint, bigint) AS
SELECT id, invoice_number, direction, partner_name, amount_cents, issue_date, due_date,
       status, paid_on, description, income_id, created_at, updated_at
FROM invoices
WHERE ($1::text IS NULL OR invoice_number ILIKE $1 OR partner_name ILIKE $1)
  AND ($2::text IS NULL OR direction = $2)
  AND ($3::text IS NULL OR status = $3)
  AND ($5::date IS NULL OR issue_date >= $5)
  AND ($6::date IS NULL OR issue_date <= $6)
  AND (NOT $4 OR (status = 'open' AND due_date < $7))
ORDER BY due_date ASC, id ASC
LIMIT $8 OFFSET $9;

EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, SUMMARY OFF)
EXECUTE overdue_totals(NULL, NULL, NULL, true, NULL, NULL, CURRENT_DATE);

EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, SUMMARY OFF)
EXECUTE overdue_page(NULL, NULL, NULL, true, NULL, NULL, CURRENT_DATE, 20, 0);
