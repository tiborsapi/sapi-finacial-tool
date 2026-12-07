@api
Feature: Income category summary API
  As the income dashboard
  I want the backend to total income per category for a date range
  So that the category chart always matches the stored data

  Background:
    Given the income API is reachable

  Scenario: Totals are grouped by category within the date range
    Given these incomes exist
      | alias     | amount_cents | category  | received_on |
      | salary    | 420050       | Salary    | YEAR-01-05  |
      | gig-one   | 50000        | Freelance | YEAR-01-10  |
      | gig-two   | 40025        | Freelance | YEAR-01-20  |
      | too-early | 11111        | Business  | YEAR-02-01  |
      | too-late  | 22222        | Other     | YEAR-04-01  |
    When I request the income summary from "YEAR-01-01" to "YEAR-01-31"
    Then the income summary response status is 200
    And the income summary total is 510075 cents
    And the income summary categories are
      | category  | total_cents | count |
      | Salary    | 420050      | 1     |
      | Freelance | 90025       | 2     |
    And the income summary period is "YEAR-01-01" to "YEAR-01-31"
    And the income summary equals the database totals from "YEAR-01-01" to "YEAR-01-31"

  Scenario: Records outside the date range are not counted
    Given these incomes exist
      | alias   | amount_cents | category | received_on |
      | inside  | 1000         | Salary   | YEAR-06-15  |
      | before  | 5000         | Salary   | YEAR-06-14  |
      | after   | 7000         | Salary   | YEAR-06-16  |
    When I request the income summary from "YEAR-06-15" to "YEAR-06-15"
    Then the income summary total is 1000 cents
    And the income summary categories are
      | category | total_cents | count |
      | Salary   | 1000        | 1     |

  Scenario: An open-ended range only needs one bound
    Given these incomes exist
      | alias | amount_cents | category | received_on |
      | early | 100          | Other    | YEAR-01-01  |
      | late  | 250          | Other    | YEAR-12-31  |
    When I request the income summary from "YEAR-06-01" to ""
    Then the income summary total is 250 cents
    When I request the income summary from "" to "YEAR-06-01"
    Then the income summary equals the database totals from "" to "YEAR-06-01"

  Scenario: An empty interval returns zeros and no categories
    When I request the income summary from "1999-01-01" to "1999-01-02"
    Then the income summary response status is 200
    And the income summary total is 0 cents
    And the income summary has no categories

  Scenario: Categories with equal totals are ordered by name
    Given these incomes exist
      | alias | amount_cents | category    | received_on |
      | a     | 500          | Other       | YEAR-03-01  |
      | b     | 500          | Business    | YEAR-03-02  |
      | c     | 900          | Salary      | YEAR-03-03  |
      | d     | 100          | Investments | YEAR-03-04  |
    When I request the income summary from "YEAR-03-01" to "YEAR-03-31"
    Then the income summary category order is "Salary, Business, Other, Investments"

  Scenario: The list filters are not applied to the summary
    Given these incomes exist
      | alias  | amount_cents | category  | received_on |
      | pay    | 300000       | Salary    | YEAR-05-01  |
      | gig    | 100000       | Freelance | YEAR-05-02  |
    When I request the income summary from "YEAR-05-01" to "YEAR-05-31" with the extra query "category=Salary&q=nothing-matches&page=9&per_page=1&sort_by=amount"
    Then the income summary response status is 200
    And the income summary total is 400000 cents
    And the income summary category order is "Salary, Freelance"

  Scenario Outline: An invalid date range is rejected
    When I request the income summary from "<from>" to "<to>"
    Then the income summary response status is 422
    And the income summary error mentions "<message>"

    Examples:
      | from       | to         | message                                      |
      | 2026-02-01 | 2026-01-01 | start date must be on or before the end date |
      | 01/02/2026 | 2026-01-31 | start date must use YYYY-MM-DD               |
      | 2026-01-01 | 2026-13-40 | end date must use YYYY-MM-DD                 |
