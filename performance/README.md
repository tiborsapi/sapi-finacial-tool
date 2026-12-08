# Performance test

The invoice scenario uses k6 and exercises list, create, and delete operations with five concurrent virtual users for 30 seconds.

Start the backend first, then run:

```bash
k6 run -e BASE_URL=http://localhost:8080 performance/invoices.js
```

The test passes when request failures stay below 1% and the 95th-percentile request duration stays below 500 ms. The scenario creates uniquely named records and deletes each successful record immediately.
