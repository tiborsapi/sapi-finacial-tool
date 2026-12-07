Feature: Budget management
  As a finance management user
  I want to manage monthly category budgets
  So that I can plan limits and track my spending

  Background:
    Given the budgets dashboard is open

  Scenario: Create a budget and persist it with an audit log
    When I add a "groceries-plan" budget for category "Food" in month "2099-05" with limit "400.00" and spent "150.00"
    Then the "groceries-plan" budget is displayed
    And the "groceries-plan" budget is saved in the database
    And the backend logs "budget_created" for the "groceries-plan" budget

  Scenario: Update a budget and persist the changes
    Given I add a "utilities-plan" budget for category "Utilities" in month "2099-06" with limit "200.00" and spent "50.00"
    When I update the "utilities-plan" budget to limit "250.00" and spent "180.00"
    Then the "utilities-plan" budget is displayed with spent "$180.00"
    And the "utilities-plan" budget is saved in the database with limit 25000 cents and spent 18000 cents
    And the backend logs "budget_updated" for the "utilities-plan" budget

  Scenario: Delete a budget and remove it from storage
    Given I add a "travel-plan" budget for category "Transport" in month "2099-07" with limit "300.00" and spent "0.00"
    When I delete the "travel-plan" budget
    Then the "travel-plan" budget is absent from the database
    And the backend logs "budget_deleted" for the "travel-plan" budget