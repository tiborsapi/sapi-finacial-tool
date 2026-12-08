# Integration design

The invoice feature uses the existing same-origin Nginx path. The browser calls `/api/invoices`; the proxy forwards requests to Axum, which uses the shared PostgreSQL pool. The frontend never connects to PostgreSQL directly.

The migration is applied during backend startup after the income migration. `transaction_id` is nullable because the current expense implementation is not yet a shared transaction table. A future transaction migration can add a foreign key.

The database integration test validates the schema directly against PostgreSQL. The end-user test validates browser behavior, API persistence, and status transitions together.
