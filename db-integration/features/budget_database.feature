Feature: Budget database
  As the finance management application
  I want budget records stored with the expected schema and constraints
  So that monthly category limits remain consistent

  Background:
    Given the budget database is available

  Scenario: The budgets table has the migrated columns and indexes
    When I inspect the budget database schema
    Then the budgets table has the required columns
    And the budgets table has the expected lookup indexes

  Scenario: A budget record can be inserted, updated, and deleted
    When I insert a "groceries" budget for category "Food" in month "2099-05" with limit 40000 cents and spent 12500 cents
    Then the "groceries" budget is persisted with its submitted values
    When I update the "groceries" budget limit to 50000 cents and spent to 25000 cents
    Then the "groceries" budget is persisted with the updated values
    When I delete the "groceries" budget
    Then the "groceries" budget no longer exists

  Scenario Outline: The database rejects invalid budget limits
    When I attempt to insert an invalid "<alias>" budget with limit <limit> cents
    Then the database rejects the budget because its limit must be positive
    And the "<alias>" budget was not persisted

    Examples:
      | alias           | limit |
      | zero-limit      | 0     |
      | negative-limit  | -100  |