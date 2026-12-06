Feature: Income by category chart
  As a finance management user
  I want to see where my income comes from
  So that I understand the category mix of a period

  Background:
    Given the income dashboard is open

  Scenario: The chart shows each category with its amount and share
    Given these incomes were saved through the API
      | alias    | amount_cents | category  | received_on |
      | pay      | 300000       | Salary    | YEAR-01-05  |
      | gig      | 100000       | Freelance | YEAR-01-20  |
      | late-gig | 100000       | Freelance | YEAR-03-10  |
    When I show the period from "YEAR-01-01" to "YEAR-03-31"
    Then the chart shows "Salary" with "$3,000.00" and "60.0%"
    And the chart shows "Freelance" with "$2,000.00" and "40.0%"

  Scenario: Changing the date range updates the chart
    Given these incomes were saved through the API
      | alias    | amount_cents | category  | received_on |
      | pay      | 300000       | Salary    | YEAR-01-05  |
      | gig      | 100000       | Freelance | YEAR-01-20  |
      | late-gig | 100000       | Freelance | YEAR-03-10  |
    When I show the period from "YEAR-01-01" to "YEAR-03-31"
    Then the chart shows "Freelance" with "$2,000.00" and "40.0%"
    When I show the period from "YEAR-01-01" to "YEAR-01-31"
    Then the chart shows "Salary" with "$3,000.00" and "75.0%"
    And the chart shows "Freelance" with "$1,000.00" and "25.0%"
    When I show the period from "YEAR-03-01" to "YEAR-03-31"
    Then the chart shows "Freelance" with "$1,000.00" and "100.0%"
    And the chart does not show "Salary"

  Scenario: The list filters do not change the chart
    Given these incomes were saved through the API
      | alias    | amount_cents | category  | received_on |
      | pay      | 300000       | Salary    | YEAR-01-05  |
      | gig      | 100000       | Freelance | YEAR-01-20  |
      | late-gig | 100000       | Freelance | YEAR-03-10  |
    And 6 more "Other" incomes of 10000 cents were saved through the API in "YEAR-02"
    When I show the period from "YEAR-01-01" to "YEAR-03-31"
    Then the chart shows "Salary" with "$3,000.00" and "53.6%"
    When I filter the income category to "Salary"
    Then the chart shows "Salary" with "$3,000.00" and "53.6%"
    And the chart shows "Freelance" with "$2,000.00" and "35.7%"
    And the chart shows "Other" with "$600.00" and "10.7%"
    When I search the income list for "YEAR-nothing-matches"
    Then the chart shows "Salary" with "$3,000.00" and "53.6%"
    When I clear the income list filters
    And I go to the next page
    Then the chart shows "Salary" with "$3,000.00" and "53.6%"

  Scenario: The chart follows creating, editing and deleting an income
    When I show the period from "YEAR-01-01" to "YEAR-12-31"
    Then the chart shows no income for the period
    When I add a "pay" income of "1000.00" in category "Salary" received on "YEAR-02-01"
    Then the chart shows "Salary" with "$1,000.00" and "100.0%"
    And the chart total matches the database from "YEAR-01-01" to "YEAR-12-31"
    When I add a "gig" income of "250.00" in category "Freelance" received on "YEAR-02-02"
    Then the chart shows "Salary" with "$1,000.00" and "80.0%"
    And the chart shows "Freelance" with "$250.00" and "20.0%"
    When I update the "gig" income to "gig-updated" for "1000.00"
    Then the chart shows "Freelance" with "$1,000.00" and "50.0%"
    When I delete the "gig-updated" income
    Then the chart shows "Salary" with "$1,000.00" and "100.0%"
    And the chart does not show "Freelance"
    And the chart total matches the database from "YEAR-01-01" to "YEAR-12-31"

  Scenario: A period without income shows an empty state
    When I show the period from "1999-01-01" to "1999-01-31"
    Then the chart shows no income for the period
