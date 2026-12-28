import assert from "node:assert/strict";
import test from "node:test";
import type { VarianceWorkbookAnalysisResponse } from "@workspace/api-client-react";
import {
  getOverviewComparison,
  getOverviewDataSource,
  workbookSessionReducer,
} from "./workbookSession.ts";
import { COMPARISON_OPTIONS } from "./sampleData.ts";

const uploadedResult = {
  comparison: COMPARISON_OPTIONS[1],
} as VarianceWorkbookAnalysisResponse;

test("session upload selects the analyst workbook view and leaves admin on sample data", () => {
  const state = workbookSessionReducer(null, {
    type: "analysis-succeeded",
    result: uploadedResult,
  });

  assert.equal(getOverviewDataSource("analyst", state), "uploaded");
  assert.equal(getOverviewDataSource("admin", state), "sample");
  assert.equal(
    getOverviewComparison("analyst", state, COMPARISON_OPTIONS[0]),
    COMPARISON_OPTIONS[1],
  );
  assert.equal(
    getOverviewComparison("admin", state, COMPARISON_OPTIONS[0]),
    COMPARISON_OPTIONS[0],
  );

  // Route changes do not dispatch a session reset; the in-memory result remains available.
  assert.equal(getOverviewDataSource("analyst", state), "uploaded");
});

test("return to sample data and a fresh session clear the temporary result", () => {
  const state = workbookSessionReducer(uploadedResult, {
    type: "return-to-sample-data",
  });

  assert.equal(state, null);
  assert.equal(getOverviewDataSource("analyst", state), "sample");
  assert.equal(getOverviewComparison("analyst", state, COMPARISON_OPTIONS[0]), COMPARISON_OPTIONS[0]);
});
