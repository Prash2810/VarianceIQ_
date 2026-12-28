# VarianceIQ

VarianceIQ analyzes FY2026 depreciation variances from validated workbooks and stores sanitized aggregate results for the Analyst and Admin workspaces.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `lib/api-spec/openapi.yaml` — source of truth for API routes and response contracts
- `lib/db/src/schema/` — PostgreSQL schema definitions
- `artifacts/api-server/src/routes/variance/workbook-upload.ts` — workbook validation, deterministic analysis, and persistence routes
- `artifacts/api-server/src/lib/workbook-submission-store.ts` — persistent latest-submission store
- `artifacts/variance-iq/src/App.tsx` — role workspaces, upload flow, and saved-result hydration

## Architecture decisions

- Workbook calculations remain deterministic; validated aggregates persist both supported comparisons, region/category groupings, and schedule-derived monthly trend points.
- The latest saved submission is shared across the Analyst and Admin demo workspaces; there is no user-level authentication or submission isolation.
- Raw workbooks, project/asset identifiers, project rows, and source lineage are not stored. Persisted building summaries use anonymous labels.
- Saved records remain pending/unreviewed because no approval workflow is implemented.

## Product

The app provides role-based FY2026 USD depreciation analysis, supported workbook intake, reconciliation results, and optional analyst-reviewed AI commentary.

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

- After changing DB schema, run `pnpm --filter @workspace/db run push` against the development database. Do not add startup DDL.
- The development PostgreSQL schema is separate from production; publishing applies production schema changes.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
