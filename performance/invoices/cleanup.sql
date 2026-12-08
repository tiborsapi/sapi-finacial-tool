-- Removes every invoice the performance tests created (seeded and written by PT-04).
DELETE FROM invoices WHERE invoice_number LIKE 'perf-%';
