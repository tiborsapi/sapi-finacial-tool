Feature: Invoice tracking
  Scenario: Create and pay an invoice
    Given the invoice page is open
    When I add invoice "rent-2026" for "850.00" with due date "2026-12-20"
    Then invoice "rent-2026" is displayed
    When I mark invoice "rent-2026" as paid
    Then invoice "rent-2026" has the paid status

  Scenario: Edit and delete an invoice
    Given the invoice page is open
    When I add invoice "phone-2026" for "35.00" with due date "2026-12-21"
    When I edit invoice "phone-2026" to amount "40.00"
    Then invoice "phone-2026" shows amount "$40.00"
    When I delete invoice "phone-2026"
    Then invoice "phone-2026" is absent
