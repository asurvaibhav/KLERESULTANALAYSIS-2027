# Result Calculation Rules

This document explains how internal-assessment results are calculated in the database and displayed across the Result Sheet and Dashboard.

## 1. Subject-Level Status

Each student's mark in an applicable subject is classified as follows:

- **PASS**: Numeric marks obtained are greater than or equal to the subject passing marks.
- **FAIL**: Numeric marks obtained are strictly below the subject passing marks.
- **ABSENT (`AB` / `ABSENT`)**: The student did not attend the assessment. Stored with `marks_obtained = NULL` (never `0`).
- **NOT_ELIGIBLE (`NE`)**: The student was not eligible to appear (for example, attendance shortage). Stored with `marks_obtained = NULL`.
- **MALPRACTICE (`MPC`)**: Reported malpractice case. Stored with `marks_obtained = NULL`.
- **PENDING**: Blank/unentered mark cell. Generates a warning during import and is never converted to `0`.
- **EXEMPT / NOT_APPLICABLE**: Subject does not apply to this student's elective group or specialisation (for example, a blank 3rd elective column for a 2-elective specialisation). Excluded from total maximum marks and pass/fail evaluation.

## 2. Default Passing Threshold

- When an assessment configuration does not specify a custom passing mark, the default threshold is **50% of maximum marks** (`result_rules.default_pass_percent = 50`).
- Example: For a 40-mark paper, passing marks default to `20`; for a 20-mark paper, passing marks default to `10`.
- Decimal marks (for example, `3.5`, `20.5`) are supported where configured.

## 3. Student Overall Result

Calculated purely from the student's applicable subject statuses:

- **PASS**: All applicable subjects have status `PASS` (no `FAIL`, `AB`, `NE`, `MPC`, or `PENDING`).
- **FAIL**: At least one applicable subject has status `FAIL`.
- **INCOMPLETE**: One or more applicable subjects are missing (`PENDING`).
- **WITHHELD**: Result is administratively withheld or flagged for malpractice.
- **ABSENT / NOT_ELIGIBLE**: Used when all applicable subjects carry `ABSENT` or `NOT_ELIGIBLE`.

When an uploaded sheet includes a Total, Percentage, or Result column, the importer compares those written values against the system calculation and reports every discrepancy in the Reconciliation panel. The **system calculation always wins**.

## 4. Two Pass Percentages

The database computes both pass percentages for every exam summary and division comparison:

1. **Pass % of Appeared**: `(Passed Students / Appeared Students) x 100`
2. **Pass % of Enrolled**: `(Passed Students / Total Enrolled Students) x 100`

The headline KPI displays the basis configured in `result_rules.class_pass_basis` (default: `appeared`). Hovering over the Pass % KPI card shows both figures.

## 5. Missing Data Rule

Whenever a denominator is zero (no appeared students or no approved results yet), percentages and averages return `NULL` from SQL and are displayed as **`N/A`** in the user interface — never `0%` or `0.0`.

## 6. Open College Decisions

The following academic policy items remain pending formal college confirmation and should be reviewed before final university reporting:

- **Official meaning of `NE` (Not Eligible)**: Confirm whether `NE` students should remain excluded from the appeared denominator or count as failed for internal reporting.
- **Official meaning of `MPC` (Malpractice)**: Confirm whether `MPC` should display as `WITHHELD`, `FAIL`, or a distinct label on printed broadsheets.
- **Official headline Pass % basis**: Confirm whether college management reports prefer `appeared` or `enrolled` as the default `result_rules.class_pass_basis`.
- **Grace marks**: Grace-mark allocation rules are **not implemented** in this release.
- **Division I-D sheet exceptions**: Review any division-specific formatting or elective exceptions in Sem V sheets with the examination coordinator before approving official batches.
