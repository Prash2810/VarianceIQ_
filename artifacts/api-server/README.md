# VarianceIQ API

## FY2026 depreciation analysis

`POST /api/variance/analyze` accepts an `application/json` body up to 64 KB. The endpoint runs the deterministic calculator on supplied monthly amounts; it does not parse Excel workbooks, use AI, or persist data.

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
