Feature: Invoice database
  As the finance management application
  I want the invoices table to enforce the invoice rules on its own
  So that invalid invoice data can never be stored, not even by direct SQL

  Background:
    Given the invoice database is available

  Scenario: The invoices table has the migrated columns, constraints and indexes
    When I inspect the invoice database schema
    Then the invoices table has the required columns
    And the invoices table has the named business rule constraints
    And the invoices table has a unique index on the lower-cased invoice number
    And the invoices table has the expected lookup indexes

  Scenario: An invoice can be inserted, paid and deleted
    When I insert an issued invoice "lifecycle" of 150000 cents issued on "2026-12-01" and due on "2026-12-15"
    Then the stored invoice "lifecycle" has status "open" and no payment date
    When I mark the invoice "lifecycle" as paid on "2026-12-10"
    Then the stored invoice "lifecycle" has status "paid" and payment date "2026-12-10"
    When I delete the invoice "lifecycle"
    Then the invoice "lifecycle" is no longer stored

  Scenario: Invoice numbers are unique regardless of case
    Given an issued invoice "duplicate" is stored
    When I insert another invoice with the number of "duplicate" in upper case
    Then the database rejects the invoice with a unique violation of "invoices_number_unique_idx"

  Scenario Outline: The database rejects an invoice that breaks a business rule
    When I attempt to insert an invoice "<alias>" with <rule broken>
    Then the database rejects the invoice with a check violation of "<constraint>"
    And the invoice "<alias>" is no longer stored

    Examples:
      | alias           | rule broken                             | constraint                       |
      | zero-amount     | an amount of zero                       | invoices_amount_cents_check      |
      | negative-amount | a negative amount                       | invoices_amount_cents_check      |
      | early-due       | a due date before the issue date        | invoices_due_after_issue         |
      | paid-no-date    | status paid without a payment date      | invoices_paid_on_matches_status  |
      | open-with-date  | status open with a payment date         | invoices_paid_on_matches_status  |
      | paid-too-early  | a payment date before the issue date    | invoices_paid_on_matches_status  |
      | bad-status      | an unknown status                       | invoices_status_check            |
      | bad-direction   | an unknown direction                    | invoices_direction_check         |
      | received-linked | a linked income on a received invoice   | invoices_income_only_when_issued |

  Scenario: An issued invoice keeps existing when its linked income is deleted
    Given an issued invoice "linked" is linked to a stored income
    When I delete the income linked to the invoice "linked"
    Then the invoice "linked" is still stored without a linked income

  Scenario: An invoice cannot be linked to an income that does not exist
    When I attempt to insert an invoice "orphan" linked to a missing income
    Then the database rejects the invoice with a foreign key violation of "invoices_income_id_fkey"
