Feature: Display currency
  As a finance management user
  I want to see my income in a currency of my choice
  So that amounts in different currencies can be compared

  Background:
    Given the income dashboard is open

  Scenario: Switch the display currency and remember the choice
    Given the exchange rate of "USD" on "2001-01-05" is 1.25
    When I record a "dollar-pay" income of "125.00" in "USD" received on "2001-01-05" in the form
    And I choose "EUR" as the display currency
    Then the "dollar-pay" income shows "+$125.00" converted to "≈ €100.00"
    And the income total is "€100.00"
    When I reload the dashboard and search for the "dollar-pay" income
    Then the display currency is still "EUR"
    And the "dollar-pay" income shows "+$125.00" converted to "≈ €100.00"
    And the "dollar-pay" income is stored as 12500 cents in "USD"

  Scenario: Show a foreign currency income in the display currency
    Given the exchange rate of "USD" on "2001-01-05" is 1.25
    And I create a "euro-pay" income of 10000 cents in "EUR" received on "2001-01-05" through the API
    When I reload the dashboard and search for the "euro-pay" income
    Then the "euro-pay" income shows "+€100.00" converted to "≈ $125.00"
