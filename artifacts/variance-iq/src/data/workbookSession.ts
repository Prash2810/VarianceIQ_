import type { VarianceWorkbookAnalysisResponse } from "@workspace/api-client-react";
import type { VarianceComparison } from "./sampleData.ts";

export type WorkbookSessionAction =
  | { type: "analysis-succeeded"; result: VarianceWorkbookAnalysisResponse }
  | { type: "return-to-sample-data" };

export function workbookSessionReducer(
  state: VarianceWorkbookAnalysisResponse | null,
  action: WorkbookSessionAction,
): VarianceWorkbookAnalysisResponse | null {
  return action.type === "analysis-succeeded" ? action.result : null;
}

export function getOverviewDataSource(
  role: "analyst" | "admin",
  uploadedResult: VarianceWorkbookAnalysisResponse | null,
): "uploaded" | "sample" {
  return role === "analyst" && uploadedResult ? "uploaded" : "sample";
}

export function getOverviewComparison(
  role: "analyst" | "admin",
  uploadedResult: VarianceWorkbookAnalysisResponse | null,
  selectedComparison: VarianceComparison,
): VarianceComparison {
  return getOverviewDataSource(role, uploadedResult) === "uploaded"
    ? uploadedResult!.comparison
    : selectedComparison;
}
