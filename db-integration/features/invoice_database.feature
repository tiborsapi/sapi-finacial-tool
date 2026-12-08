Feature: Invoice database
  Background:
    Given the invoice database is available

  Scenario: Invoice schema is constrained
    When I inspect the invoice database schema
    Then the invoice table has the required columns and constraints

  Scenario: An invoice can be paid and deleted
    When I insert invoice "invoice-001" for 125050 cents due on "2026-05-15"
    Then invoice "invoice-001" is persisted with status "open"
    When I mark invoice "invoice-001" as paid
    Then invoice "invoice-001" has status "paid"
    When I delete invoice "invoice-001"
    Then invoice "invoice-001" no longer exists

  Scenario: Invalid invoice dates are rejected
    When I attempt to insert invoice "invalid-date" with issue date "2026-05-15" and due date "2026-05-14"
    Then the database rejects the invoice date range

  Scenario: An unpaid invoice past its deadline is overdue
    When I insert an overdue invoice "overdue-001"
    Then invoice "overdue-001" has effective status "overdue"
