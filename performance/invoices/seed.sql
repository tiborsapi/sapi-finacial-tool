-- Replaces the performance test invoices with :count fresh ones (psql -v count=10000).
-- Mix: 40 % open (half of them overdue, so 20 % of all), 50 % paid, 10 % cancelled;
-- both directions, 500 partners, issue dates over the past year.
-- Every row is numbered "perf-…" so cleanup.sql removes exactly these rows.

DELETE FROM invoices WHERE invoice_number LIKE 'perf-%';

INSERT INTO invoices (
    id, invoice_number, direction, partner_name, amount_cents,
    issue_date, due_date, status, paid_on, description
)
SELECT
    gen_random_uuid(),
    'perf-' || n,
    CASE WHEN n % 3 = 0 THEN 'received' ELSE 'issued' END,
    'Perf Partner ' || (n % 500),
    1000 + (n * 7919) % 500000,
    due_date - 30,
    due_date,
    status,
    CASE WHEN status = 'paid' THEN due_date - 20 END,
    CASE WHEN n % 4 = 0 THEN 'Performance test invoice ' || n END
FROM (
    SELECT
        n,
        CASE
            WHEN n % 10 < 4 THEN 'open'
            WHEN n % 10 < 9 THEN 'paid'
            ELSE 'cancelled'
        END AS status,
        CASE
            WHEN n % 10 < 2 THEN CURRENT_DATE - 1 - (n % 300) -- open and overdue: 20 %
            WHEN n % 10 < 4 THEN CURRENT_DATE + 1 + (n % 60)  -- open, not yet due
            ELSE CURRENT_DATE + 30 - (n % 365)                -- paid or cancelled
        END AS due_date
    FROM generate_series(1, :count) AS n
) AS generated;

-- Keep the planner statistics current, as autovacuum would after a bulk load.
ANALYZE invoices;
