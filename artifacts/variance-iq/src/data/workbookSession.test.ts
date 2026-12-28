import assert from "node:assert/strict";
import test from "node:test";
import type { VarianceWorkbookAnalysisResponse } from "@workspace/api-client-react";
import {
  getOverviewComparison,
  getOverviewDataSource,
  getWorkspaceSessionGate,
  initialWorkbookSessionState,
  isOverviewComparisonDisabled,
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
    COMPARISON_OPTIONS[0],
  );
  assert.equal(
    getOverviewComparison(state, COMPARISON_OPTIONS[1]),
    COMPARISON_OPTIONS[1],
  );
  assert.equal(isOverviewComparisonDisabled(state), false);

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
  assert.equal(isOverviewComparisonDisabled(state), false);
  assert.equal(
    getOverviewComparison(state, COMPARISON_OPTIONS[0]),
    COMPARISON_OPTIONS[0],
  );
});

test("a persistence read or write failure does not fall back to sample data", () => {
  const failedLoad = workbookSessionReducer(initialWorkbookSessionState, {
    type: "latest-load-failed",
    message:
      "This saved result predates comparison switching and monthly trends.",
  });
  assert.equal(failedLoad.status, "unavailable");
  assert.match(failedLoad.errorMessage ?? "", /monthly trends/);
  assert.equal(getOverviewDataSource(failedLoad), "unavailable");

  const failedFirstSave = workbookSessionReducer(
    { result: null, status: "ready", errorMessage: null },
    { type: "persistence-failed" },
  );
  assert.equal(failedFirstSave.status, "unavailable");
  assert.equal(getOverviewDataSource(failedFirstSave), "unavailable");

  const failedReplacement = workbookSessionReducer(
    { result: uploadedResult, status: "ready", errorMessage: null },
    { type: "persistence-failed" },
  );
  assert.equal(failedReplacement.status, "ready");
  assert.equal(failedReplacement.result, uploadedResult);
  assert.equal(getOverviewDataSource(failedReplacement), "uploaded");
});

test("legacy saved-result errors keep upload available and clear after successful analysis", () => {
  const legacyFailure = workbookSessionReducer(initialWorkbookSessionState, {
    type: "latest-load-failed",
    message:
      "This saved result predates comparison switching and monthly trends. Upload the workbook again.",
  });

  assert.equal(legacyFailure.status, "unavailable");
  assert.match(legacyFailure.errorMessage ?? "", /Upload the workbook again/);
  assert.equal(
    getWorkspaceSessionGate(legacyFailure.status, false, false),
    "unavailable",
    "Overview stays blocked and shows the recovery message.",
  );
  assert.equal(
    getWorkspaceSessionGate(legacyFailure.status, false, true),
    null,
    "Upload Workbook remains reachable while the saved row needs reanalysis.",
  );
  assert.equal(
    getWorkspaceSessionGate("loading", false, true),
    null,
    "The upload form is also reachable while the latest-result request is pending.",
  );

  const recovered = workbookSessionReducer(legacyFailure, {
    type: "analysis-succeeded",
    result: uploadedResult,
  });
  assert.equal(recovered.status, "ready");
  assert.equal(recovered.result, uploadedResult);
  assert.equal(recovered.errorMessage, null);
  assert.equal(getOverviewDataSource(recovered), "uploaded");
  assert.equal(
    getWorkspaceSessionGate(recovered.status, true, false),
    null,
    "A successful upload restores the saved-result Overview.",
  );
});
