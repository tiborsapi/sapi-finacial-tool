Feature: Income archive storage
  Scenario: Upgrade a database containing existing income records
    Given the original income schema contains an income record
    When the income archive migration is applied
    Then the existing record keeps its details and is active
    And new income records default to active and require an archive status
