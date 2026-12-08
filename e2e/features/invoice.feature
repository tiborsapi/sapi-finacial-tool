Feature: Invoice management
  As a finance management user
  I want to record my invoices and follow their payment
  So that I always know what is open, what is paid and what is late

  Background:
    Given the invoices page is open

  Scenario: Create an invoice and persist it with an audit log
    When I add an issued invoice "web-care" of "1500.00" for partner "Acme Ltd."
    Then the invoice "web-care" is listed with status "Open"
    And the invoice "web-care" is saved in the database as "open" with 150000 cents
    And the backend logs "invoice_created" for the invoice "web-care"

  Scenario: An open invoice past its due date is flagged as overdue
    Given an open invoice "late" of 25000 cents that was due yesterday is stored
    And an open invoice "on-time" of 10000 cents that is due next week is stored
    When I list my invoices
    Then the invoice "late" is listed with status "Overdue"
    And the invoice "on-time" is listed with status "Open"
    And the summary shows "$350.00" open and "$250.00" overdue
    When I show only overdue invoices
    Then only the invoice "late" is listed

  Scenario: Mark an open invoice as paid
    Given an open invoice "to-pay" of 50000 cents that is due next week is stored
    When I list my invoices
    And I mark the invoice "to-pay" as paid
    Then the invoice "to-pay" is listed with status "Paid"
    And the invoice "to-pay" is saved in the database as paid today
    And the backend logs "invoice_status_changed" for the invoice "to-pay"

  Scenario: Link an issued invoice to the income that settled it
    Given an income "client-payment" of 150000 cents is stored
    When I add an issued invoice "settled" linked to the income "client-payment"
    Then the invoice "settled" is linked to the income "client-payment" in the database

  Scenario: Delete an invoice and remove it from storage
    Given an open invoice "obsolete" of 10000 cents that is due next week is stored
    When I list my invoices
    And I delete the invoice "obsolete"
    Then the invoice "obsolete" is absent from the database
    And the backend logs "invoice_deleted" for the invoice "obsolete"

  Scenario: A duplicate invoice number is reported in the form
    Given an open invoice "taken" of 10000 cents that is due next week is stored
    When I try to add another invoice with the number of "taken" in lower case
    Then the invoice number field shows "This invoice number already exists."

  Scenario: Saving an invoice can be followed as one trace with timings
    When I add an issued invoice "traced" of "99.00" for partner "Trace Ltd."
    Then the save of the invoice "traced" is recorded as one trace with these steps:
      | step                    | inside                  |
      | POST /api/invoices      |                         |
      | invoices.create         | POST /api/invoices      |
      | invoices.validate_input | invoices.create         |
      | INSERT invoices         | invoices.create         |
    And every step of that trace has a duration within the request's
    And the backend logs "invoice_created" with the id of that trace
