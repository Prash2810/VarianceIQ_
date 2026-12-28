import type { VarianceWorkbookAnalysisResponse } from "@workspace/api-client-react";
import type { VarianceComparison } from "./sampleData.ts";

export type WorkbookSessionAction =
  | {
      type: "latest-loaded";
      result: VarianceWorkbookAnalysisResponse | null;
    }
  | { type: "latest-load-failed" }
  | { type: "analysis-succeeded"; result: VarianceWorkbookAnalysisResponse }
  | { type: "persistence-failed" };

export interface WorkbookSessionState {
  result: VarianceWorkbookAnalysisResponse | null;
  status: "loading" | "ready" | "unavailable";
}

export const initialWorkbookSessionState: WorkbookSessionState = {
  result: null,
  status: "loading",
};

export function workbookSessionReducer(
  state: WorkbookSessionState,
  action: WorkbookSessionAction,
): WorkbookSessionState {
  if (action.type === "latest-loaded") {
    return { result: action.result, status: "ready" };
  }
  if (action.type === "latest-load-failed") {
    return { result: null, status: "unavailable" };
  }
  if (action.type === "analysis-succeeded") {
    return { result: action.result, status: "ready" };
  }
  return state.result ? state : { result: null, status: "unavailable" };
}

export function getOverviewDataSource(
  state: WorkbookSessionState,
): "uploaded" | "sample" | "loading" | "unavailable" {
  if (state.status === "loading") return "loading";
  if (state.status === "unavailable") return "unavailable";
  return state.result ? "uploaded" : "sample";
}

export function getOverviewComparison(
  state: WorkbookSessionState,
  selectedComparison: VarianceComparison,
): VarianceComparison {
  return getOverviewDataSource(state) === "uploaded"
    ? state.result!.comparison
    : selectedComparison;
}
