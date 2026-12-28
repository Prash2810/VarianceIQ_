import assert from "node:assert/strict";
import test from "node:test";
import type { VarianceWorkbookAnalysisResponse } from "@workspace/api-client-react";
import { toVarianceCommentaryInput } from "./workbookCommentary.ts";

const measure = {
  currentFy2026Usd: 1_100,
  comparisonFy2026Usd: 1_000,
  varianceUsd: 100,
  classification: "Unfavourable" as const,
  relativeVariancePercent: 10,
  materiality: {
    absoluteThresholdUsd: 10_000,
    relativeThresholdPercent: 5,
    absoluteFlag: false,
    relativeFlag: true,
    flagged: true,
  },
};

const result = {
  fiscalYear: 2026,
  currency: "USD",
  dataSource: "uploaded-workbook",
  persisted: true,
  comparison: "Current Forecast vs Prior Month Forecast",
  analysis: {
    comparison: "Current Forecast vs Prior Month Forecast",
    total: measure,
    byRegion: [{ region: "Americas", ...measure }],
    byBuilding: [{ region: "Americas", building: "Sensitive building name", ...measure }],
    byAnalystCategory: [{ analystCategory: "Timing Difference", ...measure }],
    byProject: [{
      projectId: "sensitive-project-id",
      project: "Sensitive project name",
      region: "Americas",
      building: "Sensitive building name",
      analystCategory: "Timing Difference",
      currentFy2026Usd: 1_100,
      comparisonFy2026Usd: 1_000,
      varianceUsd: 100,
      classification: "Unfavourable",
      relativeVariancePercent: 10,
      materiality: measure.materiality,
    }],
  },
  validation: {} as VarianceWorkbookAnalysisResponse["validation"],
  reconciliation: {
    status: "WARNING",
    dollarControlStatus: "PASS",
    farStatus: "PASS",
    percentageStatus: "UNVERIFIED",
    percentageDetail: "Not submitted to AI.",
    sourceTotals: {},
    controlTotals: {},
    differences: {},
    byBuilding: [],
    qaChecks: [],
    scenarioChecks: [],
    farChecks: [],
  },
  recordLineage: [{
    projectId: "sensitive-project-id",
    project: "Sensitive project name",
    sourceRecordIds: ["asset-id"],
  }],
} as unknown as VarianceWorkbookAnalysisResponse;

test("builds only an aggregated commentary summary with anonymous building groups", () => {
  const before = structuredClone(result);
  const request = toVarianceCommentaryInput(result);

  assert.equal(request.comparison, result.comparison);
  assert.equal(request.persisted, false);
  assert.equal(request.total.varianceUsd, 100);
  assert.equal(request.reconciliation.status, "WARNING");
  assert.equal(request.byBuilding[0].buildingGroup, "Building group 01");
  assert.equal("building" in request.byBuilding[0], false);
  assert.equal("byProject" in request, false);

  const serialized = JSON.stringify(request);
  assert.doesNotMatch(serialized, /Sensitive|projectId|recordLineage|asset-id/i);
  assert.deepEqual(result, before);
});

test("rejects a response that is not a saved workbook analysis", () => {
  assert.throws(
    () =>
      toVarianceCommentaryInput({
        ...result,
        dataSource: "sample-data",
      } as unknown as VarianceWorkbookAnalysisResponse),
    /saved workbook analysis/i,
  );
});
