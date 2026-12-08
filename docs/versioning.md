# Versioning and change tracking

The feature is developed as `feature/invoice-management` in all four repositories. The backend, frontend, and architecture repositories are submodules; the root repository records their exact commit IDs.

Commit order:

1. Backend migration/API/test changes.
2. Frontend client/page/test changes.
3. Architecture documentation.
4. Root integration tests, performance tests, and shared documentation.
5. Updated submodule pointers in the root repository.

The feature is additive: existing income routes and data remain unchanged.
