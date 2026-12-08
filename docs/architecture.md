# Invoice architecture change

```text
Invoice page -> invoiceApi -> Axum invoice routes -> PostgreSQL invoices
                                      |
                                      +-> effective status calculation
```

The API owns validation and status semantics. PostgreSQL owns integrity constraints. The UI owns form feedback and rendering. The optional transaction reference avoids coupling the feature to the incomplete expense model.
