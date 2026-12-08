Feature: Bank statement import tables
  As the finance application
  I want the database to guard imported bank transactions on its own
  So that a bank row can never be stored twice, lose its import, or mix with typed rows

  Scenario: The import tables exist with their columns
    When I inspect the bank import schema
    Then the "import_batches" table has the columns "id, file_name, imported_at, period_from, period_to, rows_read, imported, left_out, already_present, total_in_cents, total_out_cents, days_checked, days_mismatched, category_totals, reverted_at"
    And the "learned_categories" table has the columns "key, direction, bank_category, updated_at"
    And the "deposit_ledger" table has the columns "account, amount_cents, opened_on, closed, batch_id, closed_batch_id"

  Scenario Outline: Incomes and expenses can hold imported bank rows
    When I inspect the bank import schema
    Then the "<table>" table has the columns "currency, origin, bank_ref, bank_category, import_batch_id"
    And the "<table>" table has the indexes "<table>_bank_ref_key, <table>_import_batch_idx"

    Examples:
      | table    |
      | incomes  |
      | expenses |

  Scenario Outline: A typed row stays a USD manual row
    When I insert a typed <kind> without currency or origin
    Then the stored <kind> has currency "USD" and origin "manual"

    Examples:
      | kind    |
      | income  |
      | expense |

  Scenario Outline: The database rejects an unknown currency or origin
    When I attempt to insert a typed <kind> with <column> "<value>"
    Then the database rejects it with the check "<kind_table>_<column>_check"

    Examples:
      | kind    | kind_table | column   | value |
      | income  | incomes    | currency | EUR   |
      | income  | incomes    | origin   | bank  |
      | expense | expenses   | currency | EUR   |
      | expense | expenses   | origin   | bank  |

  Scenario Outline: A bank row must belong to an import and a typed row must not
    Given an import batch "<alias>"
    When I attempt to insert a <kind> that is <shape>
    Then the database rejects it with the check "<kind_table>_origin_consistent"

    Examples:
      | kind    | kind_table | alias | shape                          |
      | income  | incomes    | b1    | from the bank without a batch  |
      | income  | incomes    | b1    | from the bank without category |
      | income  | incomes    | b1    | typed but with a bank ref      |
      | expense | expenses   | b1    | from the bank without a batch  |
      | expense | expenses   | b1    | from the bank without category |
      | expense | expenses   | b1    | typed but with a bank ref      |

  Scenario Outline: The same bank transaction can never be stored twice
    Given an import batch "first"
    And an import batch "second"
    And a bank <kind> with reference "T1" in batch "first"
    When I attempt to insert a bank <kind> with reference "T1" in batch "second"
    Then the database rejects it as a duplicate of "<kind_table>_bank_ref_key"

    Examples:
      | kind    | kind_table |
      | income  | incomes    |
      | expense | expenses   |

  Scenario: Bank rows without a reference do not collide
    Given an import batch "b1"
    When I insert 2 bank expenses without a reference in batch "b1"
    Then batch "b1" has 2 expenses

  Scenario: An import cannot be deleted while it still has rows
    Given an import batch "b1"
    And a bank income with reference "T2" in batch "b1"
    When I attempt to delete the import batch "b1"
    Then the database refuses because rows still reference the batch

  Scenario: An import batch rejects impossible numbers
    When I attempt to insert an import batch with period from "2026-03-01" to "2026-01-31"
    Then the database rejects it with a check on "import_batches"
    When I attempt to insert an import batch with -1 rows read
    Then the database rejects it with the check "import_batches_rows_read_check"

  Scenario: Remembered categories and deposits reject invalid values
    When I attempt to remember a category for direction "up"
    Then the database rejects it with the check "learned_categories_direction_check"
    When I attempt to record a deposit of 0 cents
    Then the database rejects it with the check "deposit_ledger_amount_cents_check"

  Scenario: Reverting an import keeps the deposit history consistent
    Given an import batch "b1"
    And a deposit "D1" of 100000 cents opened by batch "b1"
    When the import batch "b1" is deleted after its rows are gone
    Then the deposit "D1" no longer points at a batch

  Scenario: The bank import migration can run again without changes
    When I run the bank import migration again inside a rolled back transaction
    Then it succeeds
