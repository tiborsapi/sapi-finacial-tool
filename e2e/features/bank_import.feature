Feature: Bank statement import
  As a finance management user with a Banca Transilvania account
  I want to import the PDF statement exported from BT Pay
  So that my real income and expenses appear without typing them, and my bank data stays on my machine

  Background:
    Given the bank import page is open
    And the browser's network traffic is recorded

  Scenario: Import a three-month statement into income and expenses
    When I choose the "monthly-3-months" statement
    Then I see "✓ All 6 days match the bank's daily totals and running balance. Nothing was missed."
    And the review lists 12 statement rows
    When I import 12 rows
    Then I see the import notice for the "monthly-3-months" statement
    And the import history shows the "monthly-3-months" statement
    And the database has 3 imported incomes and 9 imported expenses in lei for that import
    And the imported expense "Example Market One Some City" has category "Food" and bank category "groceries"
    And the imported income "Example Client" has category "Freelance" and bank category "freelance"
    And the imported expenses page shows "Example Market One Some City" with "−" and "lei"
    And the backend logs "bank_import_created" without any statement names
    And no request left this machine and no request carried the PDF

  Scenario: Importing the same statement again adds nothing
    Given the "monthly-3-months" statement has been imported
    When I choose the "monthly-3-months" statement
    Then 12 rows say "Already imported"
    And the "Import 0 rows" button is disabled

  Scenario: A password-protected statement opens with its password
    When I choose the "monthly-3-months-password" statement
    Then I am asked for the statement password
    When I enter the password "not-the-password"
    Then I see "That password is not correct. Try again."
    When I enter the statement's password
    Then the review lists 12 statement rows
    And no request carried the statement password

  Scenario: A deposit imports only its interest, also across files
    When I choose the "deposits-1" statement
    Then the row "Deposit interest" shows "40.00 lei"
    And I see "Money moved into a deposit · DEPC0003 (not spending)"
    When I import 1 row
    Then the deposit "DEPC0003" of "3000.00" lei is remembered
    When I choose the "deposits-2" statement
    Then the row "Deposit interest" shows "120.00 lei"
    When I import 1 row
    Then the imported income "Deposit interest" of "120.00" lei has category "Investments"

  Scenario: Changing the category of an imported row changes every row with that name
    Given the "monthly-3-months" statement has been imported
    When I open the income page
    And I change the category of "Example Employer" to "freelance"
    Then I see "Category changed on 2 imported income records with this name."
    And every imported income "Example Employer" has category "Freelance" and bank category "freelance"
    And the choice "in=EXAMPLE EMPLOYER" is remembered as "freelance"
    And imported incomes cannot be edited or deleted on the page

  Scenario: Reverting an import removes only its rows
    Given the expense dashboard is open
    And I add a "typed-lunch" expense of "12.50" in category "Food"
    And the "monthly-3-months" statement has been imported
    When I revert the "monthly-3-months" import and type "REVERT"
    Then I see the revert notice for the "monthly-3-months" statement
    And the import of "monthly-3-months" has no rows left and is marked reverted
    And the "typed-lunch" expense is saved in the database
    And the backend logs "bank_import_reverted" without any statement names
    When I remove the "monthly-3-months" import from the history
    Then the import of "monthly-3-months" is gone
