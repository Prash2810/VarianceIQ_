# VarianceIQ

VarianceIQ is a corporate FP&A demonstration application for deterministic
FY2026 depreciation variance analysis. It helps analysts and regional
consolidators review validated workbook data, compare forecast amounts with an
approved baseline, and inspect reconciliations before drawing conclusions.

## Product scope

- **Target users:** FP&A analysts and Admin / Regional Consolidator users.
- **MVP financial scope:** FY2026 depreciation, in USD.
- **Supported comparisons:**
  - Current Forecast vs Prior Month Forecast
  - Current Forecast vs Approved Budget
- **Supported workbook schedules:** AS1 asset-level schedules; AS2 and AS3
  project-level schedules; and `Project_Changes` analyst classifications.
  The v3 parser also validates the workbook's master and control worksheets;
  see [Workbook support](#workbook-support).
- **FY2026 treatment:** January–October are actuals and November–December are
  forecast for current and prior snapshots. Budget comparison values use
  January–December.
- **Analysis:** Deterministic totals, variance and materiality; monthly trend;
  regional, building, project, and analyst-category groupings; and workbook
  control reconciliation.
- **Persistence:** Successful validated workbook aggregates are stored in the
  configured Replit-managed PostgreSQL database and shared by the demo
  Analyst and Admin workspaces.
- **Optional AI commentary:** Gemini can draft bounded commentary from
  anonymized aggregate evidence after an explicit user action. Commentary is
  optional and cannot change deterministic amounts, classifications, or
  reconciliation results. Provider availability is not guaranteed; this
  project has previously received Google `503 ServiceUnavailable` responses.

The workbook parser and financial calculator do not use AI. Illustrative
screens and sample values are demonstration data, not actual company
financials. Uploaded results are calculated from the supplied workbook and
remain pending/unreviewed; the application does not claim that the workbook
has been approved.

## Architecture

```text
Analyst selects v3 .xlsx + comparison
              |
              v
Express upload route -> workbook validation and parsing
              |
              v
Deterministic FY2026 calculator -> both comparison views, monthly trend,
                                   groupings, and reconciliation
              |
              v
PostgreSQL stores sanitized aggregate result (not the source workbook)
              |
              v
Analyst and Admin workspaces load the latest saved aggregate

Explicit "Generate commentary" action -> bounded anonymized summary
                                      -> optional server-side Gemini draft
```

The deterministic calculation is the source of truth. The workbook's control
worksheets are used for reconciliation, not to fabricate calculated values.
Analyst-provided categories remain authoritative.

## Technology stack

- pnpm workspaces, Node.js 24, TypeScript
- React, Vite, and TypeScript frontend
- Express 5 API
- PostgreSQL with Drizzle ORM
- ExcelJS-based workbook parsing and XLSX container checks
- Zod validation and generated API types/hooks from the OpenAPI specification
- Optional Google GenAI SDK for server-side Gemini commentary

## Repository layout

```text
artifacts/
  api-server/       Express API, workbook parser, calculator, persistence
  variance-iq/      React application
  mockup-sandbox/   Component preview app
lib/
  api-spec/         OpenAPI source of truth
  api-client-react/ Generated React API client
  api-zod/          Generated request and response schemas
  db/               PostgreSQL connection and Drizzle schema
scripts/            Workspace scripts
```

## Setup and run

Use pnpm for package management:

```sh
pnpm install
pnpm --filter @workspace/db run push
pnpm --filter @workspace/api-server run dev
pnpm --filter @workspace/variance-iq run dev
```

Run the API and frontend development commands in separate terminals.
The database schema push command is for the development database. Do not run
it against production as part of local setup. In Replit, the API and web app
are also available as the configured `artifacts/api-server` and
`artifacts/variance-iq` workflows.

Configure environment variables through Replit's environment/secrets
management, not in source files or committed `.env` files:

- `DATABASE_URL` — required by the API and database schema tooling; supplied
  by the configured PostgreSQL database.
- `PORT` — API listener port supplied by the configured workflow/runtime.
- `GEMINI_API_KEY` — optional server-side secret for commentary. Add it through
  Replit Secrets only. Deterministic upload and analysis do not require it.
- `GEMINI_COMMENTARY_TIMEOUT_MS` — optional server-side commentary timeout
  setting; the application bounds accepted values.

The root `.gitignore` excludes `.env` and `.env.*`. Never commit credentials or
put them in frontend configuration, `.replit`, request data, or documentation.

## Workbook support

The upload route accepts the VarianceIQ synthetic v3 `.xlsx` format only. The
parser requires the v3 sheet set:

`Start_Here`, `Building_Master`, `AS1_Current`, `AS1_Prior`, `Budget_AS1`,
`AS2_Current`, `AS2_Prior`, `Budget_AS2`, `AS3_Current`, `AS3_Prior`,
`Budget_AS3`, `Project_Changes`, `Control_Summary`, `QA_Checks`,
`FAR_Reconciliation`, and `Scenario_QA`.

AS1 records are assets; AS2 and AS3 records are projects. The parser preserves
asset IDs as distinct from project IDs, maps only supported analyst category
labels, and checks FAR links before combining capitalized assets with their
originating projects. It rejects missing monthly values, malformed cells,
unsupported labels, invalid workbook structure, and other validation
problems with sheet/row/column-oriented issues. The upload limit is 10 MB, and
the deterministic analysis limit is 100 records after valid FAR merges.

The workbook is not retained. A successful upload stores sanitized analysis
aggregates and anonymous building labels, not the raw workbook or
project/asset identifiers. Old saved results that do not contain both
comparisons and the monthly series require a new workbook upload to rebuild
those values.

## API routes

Routes are mounted below `/api`:

- `POST /api/variance/analyze` — deterministic calculation from validated
  JSON monthly inputs.
- `POST /api/variance/workbook/analyze` — validate, parse, analyze, reconcile,
  and persist a v3 workbook.
- `GET /api/variance/workbook/latest` — load the latest saved aggregate, or
  return an empty result when none exists.
- `POST /api/variance/commentary` — generate optional commentary from a
  bounded anonymized summary. This request is separate from workbook analysis
  and is made only after the user asks for commentary.

See [`artifacts/api-server/README.md`](artifacts/api-server/README.md) for
request/response details, validation rules, and synthetic examples.

## Tests and builds

Run the workspace typecheck and all package builds:

```sh
pnpm run typecheck
pnpm run build
```

Run the API and frontend test suites:

```sh
pnpm --filter @workspace/api-server run test
pnpm --filter @workspace/variance-iq run test
```

The API test command builds the API bundle before running its Node test suite.
Tests use synthetic data and mocked providers; they do not need a live Gemini
request or production financial workbook.

## Current limitations and safety notes

- This is a demonstration application with **no production-grade
  authentication** or per-user submission isolation. The latest aggregate is
  shared across the Analyst and Admin demo workspaces.
- There is **no full approval or audit workflow**. Saved workbook submissions
  remain pending/unreviewed; sample Admin workflows are illustrative.
- The **raw workbook is not retained**. A saved aggregate cannot recreate a
  source workbook or missing source detail.
- **Gemini is optional and availability is provider-dependent.** Google has
  previously returned `503 ServiceUnavailable`; deterministic analysis remains
  available when commentary is unavailable.
- **After publishing, verify the production deployment and database schema**
  before relying on it. Development and production database schemas are
  separate.
- Sample values and the reference synthetic workbook are illustrative only;
  they are not actual financial results or evidence about a real entity.
