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
- `comparison`: exactly `Current Forecast vs Prior Month Forecast` or `Current Forecast vs Approved Budget`. The selection determines the initial Overview view; both validated comparison baselines are calculated from the same parsed workbook.

The parser validates the v3 template and required headers in all 16 worksheets: `Start_Here`, `Building_Master`, `AS1_Current`, `AS1_Prior`, `Budget_AS1`, `AS2_Current`, `AS2_Prior`, `Budget_AS2`, `AS3_Current`, `AS3_Prior`, `Budget_AS3`, `Project_Changes`, `Control_Summary`, `QA_Checks`, `FAR_Reconciliation`, and `Scenario_QA`. AS1 rows are asset-level; AS2/AS3 rows are project-level. The workbook must supply all Jan–Oct actuals and Nov–Dec forecast values for current and prior schedules, plus Jan–Dec values for budget schedules. Blank or malformed amounts, unavailable formula results, invalid dates, duplicate IDs, unknown locations/categories, missing sheets, and unsupported headers return HTTP 400 with `issues` entries containing `sheet`, `row`, `column`, `code`, and `message`. File type/signature errors return 400 or 415; oversize files return 413.

The analyst category is taken from `Project_Changes.Analyst_Variance_Category` using only these explicit labels: `New project` → `New Project`, `Cancelled project` → `Cancelled Project`, `Timing difference` → `Timing Difference`, `Scope increase/decrease` → `Scope Increase/Decrease`, `FAR` → `FAR`, and `Others` → `Others`. Any other label is rejected; categories are never inferred or reclassified. AS1 asset IDs remain distinct from project IDs. A FAR asset is merged into its originating project only when its stable linked ID, capex allocation, building, and `FAR_Reconciliation` controls match. The parser rejects inconsistent FAR links instead of treating the capitalization as additional project depreciation. A genuinely absent current/prior project can be zero-filled only when `Project_Changes` explicitly marks it as new or cancelled; blank months are never treated as zero. The deterministic calculator limit is 100 analysis records after valid FAR merges; the server rejects workbooks over that limit instead of truncating them.

The upload response includes the selected deterministic analysis, `comparisonAnalyses` for both supported baselines, 12 monthly totals for current/prior/budget by region, workbook validation, reconciliation, and a generated `submissionId`, `filename`, timestamps, and `reviewStatus: "pending_unreviewed"`. The monthly points are derived from the prepared asset/project records after validated FAR merges, not from annual control totals. A successful analysis is saved in PostgreSQL. The raw workbook, project IDs, asset IDs, project-level rows, and source lineage are not stored. Saved building summaries use anonymous `Building group NN` labels; region and analyst-category totals remain available, including region/category groupings for filtering. Admin review is honestly marked pending/unreviewed because no approval action exists.

`GET /api/variance/workbook/latest` returns `{"submission": <saved analysis>}` or `{"submission": null}` when the database has no saved upload. The latest saved record is shared by the Analyst and Admin workspaces. Old saved records that predate both-comparison and monthly aggregates return `409 WORKBOOK_REANALYSIS_REQUIRED`; the original workbook is not retained, so it must be uploaded again to derive those missing amounts safely. There is no user authentication or per-user submission isolation in this demonstration, so anyone who can reach this app can access the same latest aggregate result. Add access control before using this with confidential financial data.

If the database read or write fails, the API returns `503 WORKBOOK_PERSISTENCE_UNAVAILABLE`. The UI displays the storage failure and does not silently substitute sample data. Sample data is shown only after a successful empty-database response.

The parser validates the v3 template and required headers in all 16 worksheets: `Start_Here`, `Building_Master`, `AS1_Current`, `AS1_Prior`, `Budget_AS1`, `AS2_Current`, `AS2_Prior`, `Budget_AS2`, `AS3_Current`, `AS3_Prior`, `Budget_AS3`, `Project_Changes`, `Control_Summary`, `QA_Checks`, `FAR_Reconciliation`, and `Scenario_QA`. AS1 rows are asset-level; AS2/AS3 rows are project-level. The workbook must supply all Jan–Oct actuals and Nov–Dec forecast values for current and prior schedules, plus Jan–Dec values for budget schedules. Blank or malformed amounts, unavailable formula results, invalid dates, duplicate IDs, unknown locations/categories, missing sheets, and unsupported headers return HTTP 400 with `issues` entries containing `sheet`, `row`, `column`, `code`, and `message`. File type/signature errors return 400 or 415; oversize files return 413.

The analyst category is taken from `Project_Changes.Analyst_Variance_Category` using only these explicit labels: `New project` → `New Project`, `Cancelled project` → `Cancelled Project`, `Timing difference` → `Timing Difference`, `Scope increase/decrease` → `Scope Increase/Decrease`, `FAR` → `FAR`, and `Others` → `Others`. Any other label is rejected; categories are never inferred or reclassified. AS1 asset IDs remain distinct from project IDs. A FAR asset is merged into its originating project only when its stable linked ID, capex allocation, building, and `FAR_Reconciliation` controls match. The parser rejects inconsistent FAR links instead of treating the capitalization as additional project depreciation. A genuinely absent current/prior project can be zero-filled only when `Project_Changes` explicitly marks it as new or cancelled; blank months are never treated as zero. The deterministic calculator limit is 100 analysis records after valid FAR merges; the server rejects workbooks over that limit instead of truncating them.

Overall reconciliation is `FAIL` only when a deterministic dollar control or hard workbook check fails; it is `WARNING` when those checks pass but workbook note discrepancies or unverified fields remain. `Control_Summary` columns I and K are reported as `UNVERIFIED`: their formula definitions are undocumented, so the parser checks only that they contain finite numbers and does not reconcile them. `Control_Summary`, `QA_Checks`, `Scenario_QA`, and `FAR_Reconciliation` are read-only control references; none are used to fabricate calculated amounts.

The Replit-managed PostgreSQL database is configured for development. Apply schema changes in development with `pnpm --filter @workspace/db run push`; do not add startup DDL. Production schema changes are applied when the app is published.

Synthetic upload example (replace the local path with a dummy v3-format workbook):

```sh
curl -X POST http://localhost:8080/api/variance/workbook/analyze \
  -F 'file=@./synthetic-v3-workbook.xlsx;type=application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' \
  -F 'comparison=Current Forecast vs Prior Month Forecast'
```

The attached reference v3 workbook's source schedules and building `Control_Summary` dollar controls reconcile to the cent, and all four FAR reconciliations pass. Its current/prior `QA_Checks` rows are marked `PASS` but their literal notes cite older totals, so the API returns `WARNING`, preserving the dollar-control and FAR `PASS` statuses and identifying the two stale QA notes separately. The percentage columns I and K remain `UNVERIFIED`. The API does not repair or modify the workbook.

## Optional Gemini commentary

`POST /api/variance/commentary` accepts an `application/json` summary up to the API's 64 KB request limit. The Analyst Upload Workbook result view calls it only after the analyst selects **Generate commentary**. Page load and workbook upload do not call Gemini.

The browser builds this bounded, ephemeral commentary request from a successful saved workbook result. The request envelope remains `persisted: false` because the commentary summary and generated draft are not stored; the underlying deterministic workbook aggregate is persisted. The request carries one supported comparison, FY2026/USD total measures, reconciliation statuses and QA/scenario outcome counts, and bounded grouped measures. It requires:

- `total`: current FY2026, selected comparison FY2026, variance, deterministic classification, and the existing materiality flags/thresholds.
- `reconciliation`: overall, dollar-control, FAR, and percentage status plus counts of QA and scenario PASS/WARNING/FAIL/UNVERIFIED outcomes.
- `byRegion`, `byBuilding`, and `byAnalystCategory`: grouped measures that reconcile to the supplied total. Limits are 3 regions, 100 anonymous building groups, and 6 analyst categories.

Building labels must use the generated `Building group NN` form. The UI excludes project groups, project and asset IDs, building names, workbook rows, source narratives, and monthly cells. The request accepts no freeform instructions or additional fields. The server rejects inconsistent totals, unsupported statuses/categories, invalid group labels, oversized arrays, and unknown properties.

Example using synthetic values only:

```sh
curl -X POST http://localhost:8080/api/variance/commentary \
  -H 'Content-Type: application/json' \
  -d '{
    "dataSource": "uploaded-workbook",
    "persisted": false,
    "comparison": "Current Forecast vs Prior Month Forecast",
    "fiscalYear": 2026,
    "currency": "USD",
    "total": {
      "currentFy2026Usd": 1100,
      "comparisonFy2026Usd": 1000,
      "varianceUsd": 100,
      "classification": "Unfavourable",
      "materiality": {
        "flagged": true,
        "absoluteFlag": false,
        "relativeFlag": true,
        "absoluteThresholdUsd": 10000,
        "relativeThresholdPercent": 5
      }
    },
    "reconciliation": {
      "status": "WARNING",
      "dollarControlStatus": "PASS",
      "farStatus": "PASS",
      "percentageStatus": "UNVERIFIED",
      "qaOutcomes": {"pass": 1, "warning": 2, "fail": 0, "unverified": 0},
      "scenarioOutcomes": {"pass": 4, "warning": 0, "fail": 0, "unverified": 1}
    },
    "byRegion": [{
      "region": "Americas",
      "currentFy2026Usd": 1100,
      "comparisonFy2026Usd": 1000,
      "varianceUsd": 100,
      "classification": "Unfavourable",
      "materiality": {
        "flagged": true,
        "absoluteFlag": false,
        "relativeFlag": true,
        "absoluteThresholdUsd": 10000,
        "relativeThresholdPercent": 5
      }
    }],
    "byBuilding": [{
      "region": "Americas",
      "buildingGroup": "Building group 01",
      "currentFy2026Usd": 1100,
      "comparisonFy2026Usd": 1000,
      "varianceUsd": 100,
      "classification": "Unfavourable",
      "materiality": {
        "flagged": true,
        "absoluteFlag": false,
        "relativeFlag": true,
        "absoluteThresholdUsd": 10000,
        "relativeThresholdPercent": 5
      }
    }],
    "byAnalystCategory": [{
      "analystCategory": "Timing Difference",
      "currentFy2026Usd": 1100,
      "comparisonFy2026Usd": 1000,
      "varianceUsd": 100,
      "classification": "Unfavourable",
      "materiality": {
        "flagged": true,
        "absoluteFlag": false,
        "relativeFlag": true,
        "absoluteThresholdUsd": 10000,
        "relativeThresholdPercent": 5
      }
    }]
  }'
```

The response returns `executiveSummary`, evidence-referenced `keyMovements`, typed `observations`, fixed `evidenceGaps`, `analystReviewRequired: true`, and Gemini model metadata. Movement amounts, classifications, and materiality flags are copied from the validated request by the server, not generated by Gemini. The API rejects prose containing numeric claims, unsupported category/region references, unsupported evidence references, causal claims, and reconciliation-status claims. A `possible_explanation` is limited to a fixed, cautious sentence naming one cited analyst category; it cannot introduce a specific cause. Deterministic totals and statuses are never generated or modified by the model.

The API uses the official `@google/genai` SDK and the `gemini-3.5-flash-lite` model ID listed as stable in [Google's Gemini API model documentation](https://ai.google.dev/gemini-api/docs/models). The installed SDK supports `responseMimeType` and `responseJsonSchema`, and the [model capability page](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) lists structured outputs as supported. The request asks for `application/json` matching the commentary schema. Commentary uses a 45-second default timeout, low temperature, and a 512-token output cap. Set the non-secret `GEMINI_COMMENTARY_TIMEOUT_MS` server environment variable to adjust the timeout from 5,000 through 45,000 milliseconds; invalid values use the 45-second default. SDK HTTP retries are disabled (one attempt total), and the browser mutation also has retries disabled. A stable model listing does not guarantee availability for every API key, region, or moment; Google may still return `503 ServiceUnavailable`. To enable commentary, add `GEMINI_API_KEY` as a Replit Secret for the API server. Never put it in `.replit`, source files, browser code, request bodies, or prompts. If it is absent, the endpoint returns `503 AI_NOT_CONFIGURED`; workbook calculation and reconciliation still work. Commentary failures return distinct safe codes for provider rejection/error, rate limiting, timeout, malformed JSON, and semantic validation rejection.

The response parser accepts plain JSON or one complete Markdown `json` fence, then applies the same strict shape and evidence/content checks; it does not extract JSON from surrounding prose. Semantic rejections log a fixed `validationReason` such as `invalid_evidence_ref` or `unsupported_numeric_claim`. Server failure logs contain only fixed failure/reason categories, elapsed milliseconds, model ID, and numeric upstream HTTP status when the SDK provides one. They never log provider error messages/bodies, model output, prompts, request payloads, workbook data, API keys, or secrets. No provider retries or live Gemini requests run in tests, and no result or prompt is persisted.

This draft is not financial advice or a verified root-cause analysis. Aggregated results cannot establish business causes; an analyst must review all wording, amounts, categories, and control statuses before using it.
