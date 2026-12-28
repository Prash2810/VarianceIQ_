import type {
  ComparisonAnalysisResult,
  VarianceComparison,
  VarianceWorkbookAnalysisResponse,
  WorkbookMonthlyTrendPoint,
} from "@workspace/api-client-react";
import type { Region } from "./sampleData.ts";

type ComparisonAnalysisMap =
  VarianceWorkbookAnalysisResponse["comparisonAnalyses"];

export function getUploadedAnalysisForComparison(
  result: VarianceWorkbookAnalysisResponse,
  comparison: VarianceComparison,
): ComparisonAnalysisResult {
  return comparison === "Current Forecast vs Prior Month Forecast"
    ? result.comparisonAnalyses.priorMonthForecast
    : result.comparisonAnalyses.approvedBudget;
}

export interface UploadedTrendValue {
  month: WorkbookMonthlyTrendPoint["month"];
  currentUsd: number;
  comparisonUsd: number;
}

export function getUploadedTrendSeries(
  monthlyTrend: WorkbookMonthlyTrendPoint[],
  comparison: VarianceComparison,
  region: Region | "All regions",
): UploadedTrendValue[] {
  const comparisonKey =
    comparison === "Current Forecast vs Prior Month Forecast"
      ? "priorMonthForecastUsd"
      : "approvedBudgetUsd";

  return monthlyTrend.map((point) => {
    const visibleRows =
      region === "All regions"
        ? point.byRegion
        : point.byRegion.filter((item) => item.region === region);
    return {
      month: point.month,
      currentUsd: visibleRows.reduce(
        (total, item) => total + item.currentForecastUsd,
        0,
      ),
      comparisonUsd: visibleRows.reduce(
        (total, item) => total + item[comparisonKey],
        0,
      ),
    };
  });
}

export function getUploadedCategoryRows(
  analyses: ComparisonAnalysisMap,
  comparison: VarianceComparison,
  region: Region | "All regions",
) {
  const analysis =
    comparison === "Current Forecast vs Prior Month Forecast"
      ? analyses.priorMonthForecast
      : analyses.approvedBudget;
  return region === "All regions"
    ? analysis.byAnalystCategory
    : analysis.byRegionAndAnalystCategory.filter(
        (item) => item.region === region,
      );
}

export function getUploadedOverviewModel(
  result: VarianceWorkbookAnalysisResponse,
  comparison: VarianceComparison,
  region: Region | "All regions",
) {
  return {
    analysis: getUploadedAnalysisForComparison(result, comparison),
    monthlyTrend: getUploadedTrendSeries(
      result.monthlyTrend,
      comparison,
      region,
    ),
    categoryRows: getUploadedCategoryRows(
      result.comparisonAnalyses,
      comparison,
      region,
    ),
  };
}
