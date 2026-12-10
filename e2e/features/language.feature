Feature: Language selection
  As a finance management user
  I want to use the application in my own language
  So that I understand my records

  Background:
    Given the income dashboard is open

  Scenario: Switch the interface to Hungarian and remember the choice
    When I add a "magyar-ber" income of "100.00" in category "Salary"
    And I switch the language to "Magyar"
    Then the dashboard is shown in Hungarian
    And the "magyar-ber" income has the category label "Fizetés"
    When I reload the page
    Then the dashboard is shown in Hungarian
    And the "magyar-ber" income is stored with the category "Salary"
