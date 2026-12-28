import type {
  VarianceCommentaryInput,
  VarianceWorkbookAnalysisResponse,
} from "@workspace/api-client-react";

function countOutcomes(
  checks: VarianceWorkbookAnalysisResponse["reconciliation"]["qaChecks"],
): VarianceCommentaryInput["reconciliation"]["qaOutcomes"] {
  return checks.reduce(
    (counts, check) => {
      counts[check.computedStatus.toLowerCase() as keyof typeof counts] += 1;
      return counts;
    },
    { pass: 0, warning: 0, fail: 0, unverified: 0 },
  );
}

export function toVarianceCommentaryInput(
  result: VarianceWorkbookAnalysisResponse,
): VarianceCommentaryInput {
  if (result.dataSource !== "uploaded-workbook" || result.persisted !== false) {
    throw new Error("Commentary is available only for a temporary workbook analysis.");
  }
  if (result.analysis.comparison !== result.comparison) {
    throw new Error("Workbook comparison does not match its analysis result.");
  }

  const toMeasure = (measure: {
    currentFy2026Usd: number;
    comparisonFy2026Usd: number;
    varianceUsd: number;
    classification: "Unfavourable" | "Favourable" | "No movement";
    materiality: {
      flagged: boolean;
      absoluteFlag: boolean;
      relativeFlag: boolean | null;
      absoluteThresholdUsd: number;
      relativeThresholdPercent: number;
    };
  }) => ({
    currentFy2026Usd: measure.currentFy2026Usd,
    comparisonFy2026Usd: measure.comparisonFy2026Usd,
    varianceUsd: measure.varianceUsd,
    classification: measure.classification,
    materiality: {
      flagged: measure.materiality.flagged,
      absoluteFlag: measure.materiality.absoluteFlag,
      relativeFlag: measure.materiality.relativeFlag,
      absoluteThresholdUsd: measure.materiality.absoluteThresholdUsd,
      relativeThresholdPercent: measure.materiality.relativeThresholdPercent,
    },
  });

  return {
    dataSource: result.dataSource,
    persisted: result.persisted,
    comparison: result.comparison,
    fiscalYear: result.fiscalYear,
    currency: result.currency,
    total: toMeasure(result.analysis.total),
    reconciliation: {
      status: result.reconciliation.status,
      dollarControlStatus: result.reconciliation.dollarControlStatus,
      farStatus: result.reconciliation.farStatus,
      percentageStatus: result.reconciliation.percentageStatus,
      qaOutcomes: countOutcomes(result.reconciliation.qaChecks),
      scenarioOutcomes: countOutcomes(result.reconciliation.scenarioChecks),
    },
    byRegion: result.analysis.byRegion.map((group) => ({
      region: group.region,
      ...toMeasure(group),
    })),
    byBuilding: result.analysis.byBuilding.map((group, index) => ({
      region: group.region,
      buildingGroup: `Building group ${String(index + 1).padStart(2, "0")}`,
      ...toMeasure(group),
    })),
    byAnalystCategory: result.analysis.byAnalystCategory.map((group) => ({
      analystCategory: group.analystCategory,
      ...toMeasure(group),
    })),
  };
}
