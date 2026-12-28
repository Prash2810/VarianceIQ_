import type { VarianceWorkbookAnalysisResponse } from "@workspace/api-client-react";
import type { VarianceComparison } from "./sampleData.ts";

export type WorkbookSessionAction =
  | {
      type: "latest-loaded";
      result: VarianceWorkbookAnalysisResponse | null;
    }
  | { type: "latest-load-failed"; message?: string }
  | { type: "analysis-succeeded"; result: VarianceWorkbookAnalysisResponse }
  | { type: "persistence-failed" };

export interface WorkbookSessionState {
  result: VarianceWorkbookAnalysisResponse | null;
  status: "loading" | "ready" | "unavailable";
  errorMessage: string | null;
}

export const initialWorkbookSessionState: WorkbookSessionState = {
  result: null,
  status: "loading",
  errorMessage: null,
};

export function workbookSessionReducer(
  state: WorkbookSessionState,
  action: WorkbookSessionAction,
): WorkbookSessionState {
  if (action.type === "latest-loaded") {
    return { result: action.result, status: "ready", errorMessage: null };
  }
  if (action.type === "latest-load-failed") {
    return {
      result: null,
      status: "unavailable",
      errorMessage: action.message ?? null,
    };
  }
  if (action.type === "analysis-succeeded") {
    return { result: action.result, status: "ready", errorMessage: null };
  }
  return state.result
    ? state
    : {
        result: null,
        status: "unavailable",
        errorMessage:
          "The workbook could not be saved because persistent storage is unavailable.",
      };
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
  return state.status === "ready"
    ? selectedComparison
    : state.result?.comparison ?? selectedComparison;
}

export function isOverviewComparisonDisabled(
  state: WorkbookSessionState,
): boolean {
  return state.status !== "ready";
}

export function getWorkspaceSessionGate(
  status: WorkbookSessionState["status"],
  hasSavedResult: boolean,
  isUploadPage: boolean,
): "loading" | "unavailable" | null {
  if (isUploadPage) return null;
  if (status === "loading") return "loading";
  if (status === "unavailable" && !hasSavedResult) return "unavailable";
  return null;
}
