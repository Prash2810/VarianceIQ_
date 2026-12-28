import assert from "node:assert/strict";
import test from "node:test";
import type { VarianceWorkbookAnalysisResponse } from "@workspace/api-client-react";
import {
  getOverviewComparison,
  getOverviewDataSource,
  initialWorkbookSessionState,
  workbookSessionReducer,
} from "./workbookSession.ts";
import { COMPARISON_OPTIONS } from "./sampleData.ts";

const uploadedResult = {
  comparison: COMPARISON_OPTIONS[1],
} as VarianceWorkbookAnalysisResponse;

test("a saved workbook hydrates the same comparison for both dashboard roles after reload", () => {
  const state = workbookSessionReducer(initialWorkbookSessionState, {
    type: "latest-loaded",
    result: uploadedResult,
  });

  assert.equal(state.status, "ready");
  assert.equal(getOverviewDataSource(state), "uploaded");
  assert.equal(
    getOverviewComparison(state, COMPARISON_OPTIONS[0]),
    COMPARISON_OPTIONS[1],
  );
  assert.equal(
    getOverviewComparison(state, COMPARISON_OPTIONS[0]),
    COMPARISON_OPTIONS[1],
  );

  const afterRoleSwitch = workbookSessionReducer(state, {
    type: "latest-loaded",
    result: uploadedResult,
  });
  assert.equal(getOverviewDataSource(afterRoleSwitch), "uploaded");
});

test("an empty saved-submission response selects sample data", () => {
  assert.equal(getOverviewDataSource(initialWorkbookSessionState), "loading");
  const state = workbookSessionReducer(initialWorkbookSessionState, {
    type: "latest-loaded",
    result: null,
  });

  assert.equal(state.status, "ready");
  assert.equal(getOverviewDataSource(state), "sample");
  assert.equal(
    getOverviewComparison(state, COMPARISON_OPTIONS[0]),
    COMPARISON_OPTIONS[0],
  );
});

test("a persistence read or write failure does not fall back to sample data", () => {
  const failedLoad = workbookSessionReducer(initialWorkbookSessionState, {
    type: "latest-load-failed",
  });
  assert.equal(failedLoad.status, "unavailable");
  assert.equal(getOverviewDataSource(failedLoad), "unavailable");

  const failedFirstSave = workbookSessionReducer(
    { result: null, status: "ready" },
    { type: "persistence-failed" },
  );
  assert.equal(failedFirstSave.status, "unavailable");
  assert.equal(getOverviewDataSource(failedFirstSave), "unavailable");

  const failedReplacement = workbookSessionReducer(
    { result: uploadedResult, status: "ready" },
    { type: "persistence-failed" },
  );
  assert.equal(failedReplacement.status, "ready");
  assert.equal(failedReplacement.result, uploadedResult);
  assert.equal(getOverviewDataSource(failedReplacement), "uploaded");
});
