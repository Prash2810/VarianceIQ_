import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import {
  db,
  pool,
  varianceWorkbookSubmissions,
} from "@workspace/db";
import type { VarianceWorkbookAnalysisPayload } from "@workspace/api-zod";
import { databaseWorkbookSubmissionStore } from "./workbook-submission-store.ts";

const comparison = "Current Forecast vs Prior Month Forecast" as const;
const syntheticPayload = {
  fiscalYear: 2026,
  currency: "USD",
  dataSource: "uploaded-workbook",
  comparison,
  analysis: {
    comparison,
    total: {
      currentFy2026Usd: 120,
      comparisonFy2026Usd: 100,
      varianceUsd: 20,
      classification: "Unfavourable",
      relativeVariancePercent: 20,
      materiality: {
        absoluteThresholdUsd: 10_000,
        relativeThresholdPercent: 5,
        absoluteFlag: false,
        relativeFlag: true,
        flagged: true,
      },
    },
    byRegion: [],
    byBuilding: [],
    byAnalystCategory: [],
    byProject: [],
  },
  validation: {
    status: "PASS",
    validatedSheetCount: 16,
    sourceRowsCurrent: 0,
    sourceRowsPrior: 0,
    sourceRowsBudget: 0,
    projectChangeRows: 0,
    analysisRecords: 0,
    farAssetsMerged: 0,
    unlinkedAs1AssetsClassifiedFar: 0,
    categoryCounts: {
      "New Project": 0,
      "Cancelled Project": 0,
      "Timing Difference": 0,
      "Scope Increase/Decrease": 0,
      FAR: 0,
      Others: 0,
    },
    warnings: [],
  },
  reconciliation: {
    status: "PASS",
    dollarControlStatus: "PASS",
    farStatus: "PASS",
    percentageStatus: "UNVERIFIED",
    percentageDetail: "Synthetic test only.",
    sourceTotals: {},
    controlTotals: {},
    differences: {},
    byBuilding: [],
    qaChecks: [],
    scenarioChecks: [],
    farChecks: [],
  },
  recordLineage: [],
} as unknown as VarianceWorkbookAnalysisPayload;

test("PostgreSQL store saves and reloads a sanitized synthetic analysis", async () => {
  const submissionId = randomUUID();
  const createdAt = new Date(Date.now() + 30_000);
  const input = {
    submissionId,
    createdAt,
    updatedAt: createdAt,
    comparison,
    filename: "synthetic-test.xlsx",
    analysisResult: syntheticPayload,
  };

  try {
    const saved = await databaseWorkbookSubmissionStore.save(input);
    assert.equal(saved.submissionId, submissionId);
    assert.equal(saved.reviewStatus, "pending_unreviewed");

    const latest = await databaseWorkbookSubmissionStore.latest();
    assert.equal(latest?.submissionId, submissionId);
    assert.equal(latest?.analysisResult.analysis.total.currentFy2026Usd, 120);
    assert.equal(latest?.analysisResult.comparison, comparison);
  } finally {
    await db
      .delete(varianceWorkbookSubmissions)
      .where(eq(varianceWorkbookSubmissions.submissionId, submissionId));
    await pool.end();
  }
});
