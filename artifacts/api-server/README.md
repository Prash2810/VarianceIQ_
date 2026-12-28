# VarianceIQ API

## FY2026 depreciation analysis

`POST /api/variance/analyze` accepts an `application/json` body up to 64 KB. It runs the deterministic calculator on supplied monthly amounts; it does not parse Excel workbooks, use AI, or persist data.

The request requires:

- `comparison`: exactly `Current Forecast vs Prior Month Forecast` or `Current Forecast vs Approved Budget`.
- `projects`: 1–100 projects. Each item requires `projectId`, `project`, `region` (`Americas`, `EMEA`, or `APAC`), `building`, the analyst-supplied `analystCategory` (`New Project`, `Cancelled Project`, `Timing Difference`, `Scope Increase/Decrease`, `FAR`, or `Others`), `current.actualsJanOct` (exactly 10 USD values), `current.forecastNovDec` (exactly 2 USD values), and `comparisonMonthlyValues` (exactly 12 USD values for the selected comparison).
- `materiality` (optional): `absoluteUsd` and/or `relativePercent`; defaults are USD 10,000 and 5%.

Amounts must be finite USD numbers with no more than two decimal places. Missing financial amounts are rejected rather than set to zero. The response has `fiscalYear`, `currency`, and a `result` containing the selected comparison's total plus `byRegion`, `byBuilding`, `byAnalystCategory`, and `byProject` measures. Each measure includes current and comparison FY2026 totals, variance, expense favourability, relative variance, and materiality flags.

Synthetic request example:

```sh
curl -X POST http://localhost:8080/api/variance/analyze \
  -H 'Content-Type: application/json' \
  -d '{
    "comparison": "Current Forecast vs Prior Month Forecast",
    "projects": [{
      "projectId": "demo-project-001",
      "project": "Demo building renewal",
      "region": "Americas",
      "building": "Demo Building A",
      "analystCategory": "Timing Difference",
      "current": {
        "actualsJanOct": [100, 100, 100, 100, 100, 100, 100, 100, 100, 100],
        "forecastNovDec": [100, 100]
      },
      "comparisonMonthlyValues": [95, 95, 95, 95, 95, 95, 95, 95, 95, 95, 95, 95]
    }]
  }'
```

Errors return JSON with a generic `error` message and, for request validation failures, field-oriented `details`. Unexpected internal errors return only `{"error":"Internal server error."}`.

## Supported FY2026 workbook upload

`POST /api/variance/workbook/analyze` accepts `multipart/form-data` with exactly these fields:

- `file`: a VarianceIQ FY2026 synthetic v3 `.xlsx` file, at most 10 MB, with the XLSX MIME type and ZIP/XLSX signature. Macro-enabled, encrypted, unsupported, or malformed files are rejected.
- `comparison`: exactly `Current Forecast vs Prior Month Forecast` or `Current Forecast vs Approved Budget`. Only the selected baseline is analyzed.

The parser validates the v3 template and required headers in all 16 worksheets: `Start_Here`, `Building_Master`, `AS1_Current`, `AS1_Prior`, `Budget_AS1`, `AS2_Current`, `AS2_Prior`, `Budget_AS2`, `AS3_Current`, `AS3_Prior`, `Budget_AS3`, `Project_Changes`, `Control_Summary`, `QA_Checks`, `FAR_Reconciliation`, and `Scenario_QA`. AS1 rows are asset-level; AS2/AS3 rows are project-level. The workbook must supply all Jan–Oct actuals and Nov–Dec forecast values for current and prior schedules, plus Jan–Dec values for budget schedules. Blank or malformed amounts, unavailable formula results, invalid dates, duplicate IDs, unknown locations/categories, missing sheets, and unsupported headers return HTTP 400 with `issues` entries containing `sheet`, `row`, `column`, `code`, and `message`. File type/signature errors return 400 or 415; oversize files return 413.

The analyst category is taken from `Project_Changes.Analyst_Variance_Category` using only these explicit labels: `New project` → `New Project`, `Cancelled project` → `Cancelled Project`, `Timing difference` → `Timing Difference`, `Scope increase/decrease` → `Scope Increase/Decrease`, `FAR` → `FAR`, and `Others` → `Others`. Any other label is rejected; categories are never inferred or reclassified. AS1 asset IDs remain distinct from project IDs. A FAR asset is merged into its originating project only when its stable linked ID, capex allocation, building, and `FAR_Reconciliation` controls match. The parser rejects inconsistent FAR links instead of treating the capitalization as additional project depreciation. A genuinely absent current/prior project can be zero-filled only when `Project_Changes` explicitly marks it as new or cancelled; blank months are never treated as zero. The deterministic calculator limit is 100 analysis records after valid FAR merges; the server rejects workbooks over that limit instead of truncating them.

The response has `fiscalYear`, `currency`, `dataSource: "uploaded-workbook"`, `persisted: false`, the selected `comparison`, `analysis` (the calculator's total and supported region/building/category/project groupings), `validation` (row and category counts plus warnings), `reconciliation` (overall status, independent dollar-control and FAR statuses, source/control totals and differences, building controls, QA/scenario outcomes, and percentage-field status), and `recordLineage`. Overall reconciliation is `FAIL` only when a deterministic dollar control or hard workbook check fails; it is `WARNING` when those checks pass but workbook note discrepancies or unverified fields remain. `Control_Summary` columns I and K are reported as `UNVERIFIED`: their formula definitions are undocumented, so the parser checks only that they contain finite numbers and does not reconcile them. Analysis runs in memory; no file, workbook result, submission, or approval state is saved. `Control_Summary`, `QA_Checks`, `Scenario_QA`, and `FAR_Reconciliation` are read-only control references; none are used to fabricate calculated amounts.

Synthetic upload example (replace the local path with a dummy v3-format workbook):

```sh
curl -X POST http://localhost:8080/api/variance/workbook/analyze \
  -F 'file=@./synthetic-v3-workbook.xlsx;type=application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' \
  -F 'comparison=Current Forecast vs Prior Month Forecast'
```

The attached reference v3 workbook's source schedules and building `Control_Summary` dollar controls reconcile to the cent, and all four FAR reconciliations pass. Its current/prior `QA_Checks` rows are marked `PASS` but their literal notes cite older totals, so the API returns `WARNING`, preserving the dollar-control and FAR `PASS` statuses and identifying the two stale QA notes separately. The percentage columns I and K remain `UNVERIFIED`. The API does not repair or modify the workbook.
