import assert from "node:assert/strict";
import test from "node:test";
import type { VarianceWorkbookAnalysisResponse } from "@workspace/api-client-react";
import { COMPARISON_OPTIONS } from "./sampleData.ts";
import {
  getUploadedAnalysisForComparison,
  getUploadedCategoryRows,
  getUploadedOverviewModel,
  getUploadedTrendSeries,
} from "./workbookOverview.ts";
import {
  getOverviewDataSource,
  initialWorkbookSessionState,
  workbookSessionReducer,
} from "./workbookSession.ts";

function createMeasure(current: number, comparison: number) {
  const variance = current - comparison;
  return {
    currentFy2026Usd: current,
    comparisonFy2026Usd: comparison,
    varianceUsd: variance,
    classification:
      variance > 0
        ? ("Unfavourable" as const)
        : variance < 0
          ? ("Favourable" as const)
          : ("No movement" as const),
    relativeVariancePercent: comparison ? (variance / comparison) * 100 : null,
    materiality: {
      absoluteThresholdUsd: 10_000,
      relativeThresholdPercent: 5,
      absoluteFlag: false,
      relativeFlag: false,
      flagged: false,
    },
  };
}

function createAnalysis(comparison: string, baseline: number) {
  return {
    comparison,
    total: createMeasure(300, baseline),
    byRegion: [
      { region: "Americas" as const, ...createMeasure(100, baseline / 3) },
      { region: "EMEA" as const, ...createMeasure(100, baseline / 3) },
      { region: "APAC" as const, ...createMeasure(100, baseline / 3) },
    ],
    byBuilding: [],
    byAnalystCategory: [
      {
        analystCategory: "New Project" as const,
        ...createMeasure(180, baseline / 2),
      },
      {
        analystCategory: "FAR" as const,
        ...createMeasure(120, baseline / 2),
      },
    ],
    byRegionAndAnalystCategory: [
      {
        region: "Americas" as const,
        analystCategory: "New Project" as const,
        ...createMeasure(60, baseline / 6),
      },
      {
        region: "EMEA" as const,
        analystCategory: "FAR" as const,
        ...createMeasure(40, baseline / 6),
      },
    ],
    byProject: [],
  };
}

function createUploadedResult() {
  const monthlyTrend = Array.from({ length: 12 }, (_, index) => ({
    month: [
      "Jan", "Feb", "Mar", "Apr", "May", "Jun",
      "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ][index] as "Jan" | "Feb" | "Mar" | "Apr" | "May" | "Jun" | "Jul" | "Aug" | "Sep" | "Oct" | "Nov" | "Dec",
    byRegion: [
      {
        region: "Americas" as const,
        currentForecastUsd: 10 + index,
        priorMonthForecastUsd: 8 + index,
        approvedBudgetUsd: 6 + index,
      },
      {
        region: "EMEA" as const,
        currentForecastUsd: 20 + index,
        priorMonthForecastUsd: 18 + index,
        approvedBudgetUsd: 16 + index,
      },
      {
        region: "APAC" as const,
        currentForecastUsd: 30 + index,
        priorMonthForecastUsd: 28 + index,
        approvedBudgetUsd: 26 + index,
      },
    ],
  }));
  return {
    comparison: COMPARISON_OPTIONS[0],
    analysis: createAnalysis(COMPARISON_OPTIONS[0], 240),
    comparisonAnalyses: {
      priorMonthForecast: createAnalysis(COMPARISON_OPTIONS[0], 240),
      approvedBudget: createAnalysis(COMPARISON_OPTIONS[1], 180),
    },
    monthlyTrend,
  } as unknown as VarianceWorkbookAnalysisResponse;
}

test("uploaded Overview switches deterministic category and regional totals by comparison", () => {
  const result = createUploadedResult();
  const session = workbookSessionReducer(initialWorkbookSessionState, {
    type: "latest-loaded",
    result,
  });
  const prior = getUploadedAnalysisForComparison(result, COMPARISON_OPTIONS[0]);
  const budget = getUploadedAnalysisForComparison(result, COMPARISON_OPTIONS[1]);
  const uploadedModel = getUploadedOverviewModel(
    result,
    COMPARISON_OPTIONS[0],
    "All regions",
  );

  assert.equal(getOverviewDataSource(session), "uploaded");
  assert.equal(prior.total.comparisonFy2026Usd, 240);
  assert.equal(budget.total.comparisonFy2026Usd, 180);
  assert.equal(uploadedModel.analysis.total.comparisonFy2026Usd, 240);
  assert.deepEqual(
    uploadedModel.categoryRows.map((row) => row.analystCategory),
    ["New Project", "FAR"],
  );
  assert.equal(uploadedModel.monthlyTrend.length, 12);
  assert.notEqual(
    prior.byRegion[0]?.varianceUsd,
    budget.byRegion[0]?.varianceUsd,
  );

  const priorCategories = getUploadedCategoryRows(
    result.comparisonAnalyses,
    COMPARISON_OPTIONS[0],
    "All regions",
  );
  const budgetCategories = getUploadedCategoryRows(
    result.comparisonAnalyses,
    COMPARISON_OPTIONS[1],
    "All regions",
  );
  assert.equal(priorCategories[0]?.varianceUsd, 60);
  assert.equal(budgetCategories[0]?.varianceUsd, 90);
});

test("region filter changes uploaded monthly and category data without sample rows", () => {
  const result = createUploadedResult();
  const allRegions = getUploadedTrendSeries(
    result.monthlyTrend,
    COMPARISON_OPTIONS[0],
    "All regions",
  );
  const americasPrior = getUploadedTrendSeries(
    result.monthlyTrend,
    COMPARISON_OPTIONS[0],
    "Americas",
  );
  const americasBudget = getUploadedTrendSeries(
    result.monthlyTrend,
    COMPARISON_OPTIONS[1],
    "Americas",
  );

  assert.equal(allRegions.length, 12);
  assert.equal(allRegions[0]?.currentUsd, 60);
  assert.equal(americasPrior[0]?.currentUsd, 10);
  assert.equal(americasPrior[0]?.comparisonUsd, 8);
  assert.equal(americasBudget[0]?.comparisonUsd, 6);

  const americasCategories = getUploadedCategoryRows(
    result.comparisonAnalyses,
    COMPARISON_OPTIONS[0],
    "Americas",
  );
  assert.equal(americasCategories.length, 1);
  assert.equal(americasCategories[0]?.analystCategory, "New Project");
  assert.equal(americasCategories[0]?.varianceUsd, 20);
});
