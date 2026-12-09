Feature: Income database
  As the income management application
  I want income records stored with the expected schema and constraints
  So that persisted financial data remains consistent

  Background:
    Given the income database is available

  Scenario: The income table has the migrated columns and indexes
    When I inspect the income database schema
    Then the income table has the required columns
    And the income table has the expected lookup indexes

  Scenario: An income record can be inserted, updated, and deleted
    When I insert a "consulting" income of 125050 cents in category "Freelance" received on "2026-05-01"
    Then the "consulting" income is persisted with its submitted values
    When I update the "consulting" income to 150025 cents and category "Business"
    Then the "consulting" income is persisted with the updated values
    When I delete the "consulting" income
    Then the "consulting" income no longer exists

  Scenario Outline: The database rejects a non-positive income amount
    When I attempt to insert a "<alias>" income of <amount> cents
    Then the database rejects the income because its amount must be positive
    And the "<alias>" income was not persisted

    Examples:
      | alias          | amount |
      | zero-amount    | 0      |
      | negative-amount | -1     |

  Scenario: An income stored without a currency is recorded in USD
    When I insert a "legacy" income of 100 cents in category "Other" received on "2026-05-01"
    Then the "legacy" income has the currency "USD"

  Scenario: The database rejects a malformed currency code
    When I attempt to store an income with the currency "usd"
    Then the database rejects the row because of a check constraint

  Scenario: The database rejects a non-positive exchange rate
    When I attempt to store a "USD" exchange rate of 0
    Then the database rejects the row because of a check constraint

  Scenario: Hungarian text is stored and returned unchanged
    When I insert an income with the Hungarian text "Árvíztűrő tükörfúrógép, Fizetés – őrmester"
    Then the income is read back with exactly the same Hungarian text
    When I insert an income whose source is exactly 120 characters of Hungarian letters
    Then the income is accepted because the limit counts characters, not bytes

  Scenario: A manual exchange rate replaces the provider rate of the same day
    Given the "USD" exchange rate on "1999-01-01" is "1.08654321" from "ecb"
    Then the "USD" exchange rate on "1999-01-01" reads back as "1.08654321" from "ecb"
    When the manual "USD" exchange rate on "1999-01-01" is set to "1.1"
    Then the "USD" exchange rate on "1999-01-01" reads back as "1.10000000" from "manual"
    And only one "USD" exchange rate exists on "1999-01-01"
