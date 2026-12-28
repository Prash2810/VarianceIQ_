import assert from "node:assert/strict";
import test from "node:test";
import {
  ANALYST_CATEGORIES,
  DEFAULT_MATERIALITY_THRESHOLDS,
  VARIANCE_COMPARISONS,
  VarianceAnalysisInputError,
  analyzeDepreciationVariance,
  analyzeDepreciationVarianceForComparison,
  type DepreciationProjectInput,
} from "./variance-analysis.ts";

function comparisonAmounts(monthlyAmount: number) {
  return {
    [VARIANCE_COMPARISONS[0]]: Array(12).fill(monthlyAmount),
    [VARIANCE_COMPARISONS[1]]: Array(12).fill(monthlyAmount),
  };
}

function projectInput(
  overrides: Partial<DepreciationProjectInput> = {},
): DepreciationProjectInput {
  return {
    projectId: "project-001",
    project: "Building renewal",
    region: "Americas",
    building: "Building A",
    analystCategory: "New Project",
    current: {
      actualsJanOct: Array(10).fill(10_000),
      forecastNovDec: [12_000, 13_000],
    },
    comparisons: comparisonAmounts(10_000),
    ...overrides,
  };
}

function expectInputError(
  callback: () => unknown,
  code: VarianceAnalysisInputError["code"],
): void {
  assert.throws(callback, (error: unknown) => {
    assert.ok(error instanceof VarianceAnalysisInputError);
    assert.equal(error.code, code);
    return true;
  });
}

test("uses ten actual months plus two forecast months for FY2026", () => {
  const result = analyzeDepreciationVariance([
    projectInput({
      current: {
        actualsJanOct: Array(10).fill(100),
        forecastNovDec: [250, 350],
      },
      comparisons: {
        [VARIANCE_COMPARISONS[0]]: Array(12).fill(100),
        [VARIANCE_COMPARISONS[1]]: Array(12).fill(100),
      },
    }),
  ]);

  assert.equal(result.fiscalYear, 2026);
  assert.equal(result.currency, "USD");
  assert.equal(
    result.byComparison[VARIANCE_COMPARISONS[0]].total.currentFy2026Usd,
    1_600,
  );
  assert.equal(
    result.byComparison[VARIANCE_COMPARISONS[0]].total.comparisonFy2026Usd,
    1_200,
  );
  assert.equal(
    result.byComparison[VARIANCE_COMPARISONS[0]].total.varianceUsd,
    400,
  );
});

test("returns both supported comparisons and computes each independently", () => {
  const project = projectInput({
    current: {
      actualsJanOct: Array(10).fill(1_000),
      forecastNovDec: [1_000, 1_000],
    },
    comparisons: {
      [VARIANCE_COMPARISONS[0]]: Array(12).fill(1_000),
      [VARIANCE_COMPARISONS[1]]: Array(12).fill(900),
    },
  });

  const result = analyzeDepreciationVariance([project]);
  assert.deepEqual(Object.keys(result.byComparison), [...VARIANCE_COMPARISONS]);
  assert.equal(
    result.byComparison[VARIANCE_COMPARISONS[0]].total.varianceUsd,
    0,
  );
  assert.equal(
    result.byComparison[VARIANCE_COMPARISONS[1]].total.varianceUsd,
    1_200,
  );
});

test("calculates one selected comparison without requiring the other baseline", () => {
  const result = analyzeDepreciationVarianceForComparison(
    [
      {
        projectId: "selected-only",
        project: "Selected comparison project",
        region: "EMEA",
        building: "Building B",
        analystCategory: "FAR",
        current: {
          actualsJanOct: Array(10).fill(1_000),
          forecastNovDec: [1_500, 1_500],
        },
        comparisonMonthlyValues: Array(12).fill(1_000),
      },
    ],
    VARIANCE_COMPARISONS[1],
  );

  assert.equal(result.comparison, VARIANCE_COMPARISONS[1]);
  assert.equal(result.total.currentFy2026Usd, 13_000);
  assert.equal(result.total.comparisonFy2026Usd, 12_000);
  assert.equal(result.total.varianceUsd, 1_000);
  assert.equal(result.byProject[0]?.analystCategory, "FAR");
});

test("classifies positive, negative, and zero expense variances", () => {
  const inputs = [
    projectInput({
      projectId: "positive",
      current: {
        actualsJanOct: Array(10).fill(1_000),
        forecastNovDec: [1_000, 1_100],
      },
      comparisons: comparisonAmounts(1_000),
    }),
    projectInput({
      projectId: "negative",
      current: {
        actualsJanOct: Array(10).fill(1_000),
        forecastNovDec: [1_000, 900],
      },
      comparisons: comparisonAmounts(1_000),
    }),
    projectInput({
      projectId: "zero",
      current: {
        actualsJanOct: Array(10).fill(1_000),
        forecastNovDec: [1_000, 1_000],
      },
      comparisons: comparisonAmounts(1_000),
    }),
  ];
  const result = analyzeDepreciationVariance(inputs);
  const byId = new Map(
    result.byComparison[VARIANCE_COMPARISONS[0]].byProject.map((item) => [
      item.projectId,
      item,
    ]),
  );

  assert.equal(byId.get("positive")?.classification, "Unfavourable");
  assert.equal(byId.get("negative")?.classification, "Favourable");
  assert.equal(byId.get("zero")?.classification, "No movement");
});

test("uses configurable absolute and relative materiality thresholds", () => {
  const project = projectInput({
    current: {
      actualsJanOct: Array(10).fill(1_000),
      forecastNovDec: [1_600, 1_000],
    },
    comparisons: comparisonAmounts(1_000),
  });

  const defaultResult = analyzeDepreciationVariance([project]);
  const defaultFlags =
    defaultResult.byComparison[VARIANCE_COMPARISONS[0]].total.materiality;
  assert.equal(defaultFlags.absoluteFlag, false);
  assert.equal(defaultFlags.relativeFlag, true);
  assert.equal(defaultFlags.flagged, true);
  assert.deepEqual(defaultResult.materialityThresholds, {
    ...DEFAULT_MATERIALITY_THRESHOLDS,
  });

  const customResult = analyzeDepreciationVariance([project], {
    materiality: { absoluteUsd: 1_500, relativePercent: 15 },
  });
  const customFlags =
    customResult.byComparison[VARIANCE_COMPARISONS[0]].total.materiality;
  assert.equal(customFlags.absoluteFlag, false);
  assert.equal(customFlags.relativeFlag, false);
  assert.equal(customFlags.flagged, false);
});

test("flags an absolute threshold hit even when the relative threshold is not hit", () => {
  const project = projectInput({
    current: {
      actualsJanOct: Array(10).fill(100_000),
      forecastNovDec: [110_000, 100_000],
    },
    comparisons: comparisonAmounts(100_000),
  });

  const measure =
    analyzeDepreciationVariance([project]).byComparison[
      VARIANCE_COMPARISONS[0]
    ].total;
  assert.equal(measure.varianceUsd, 10_000);
  assert.equal(measure.materiality.absoluteFlag, true);
  assert.equal(measure.materiality.relativeFlag, false);
  assert.equal(measure.materiality.flagged, true);
});

test("handles zero comparison values without division by zero", () => {
  const currentNonZero = projectInput({
    current: {
      actualsJanOct: Array(10).fill(0),
      forecastNovDec: [0, 50],
    },
    comparisons: {
      [VARIANCE_COMPARISONS[0]]: Array(12).fill(0),
      [VARIANCE_COMPARISONS[1]]: Array(12).fill(0),
    },
  });
  const currentZero = projectInput({
    projectId: "project-zero",
    current: {
      actualsJanOct: Array(10).fill(0),
      forecastNovDec: [0, 0],
    },
    comparisons: {
      [VARIANCE_COMPARISONS[0]]: Array(12).fill(0),
      [VARIANCE_COMPARISONS[1]]: Array(12).fill(0),
    },
  });

  const result = analyzeDepreciationVariance([currentNonZero, currentZero]);
  const measure =
    result.byComparison[VARIANCE_COMPARISONS[0]].byProject.find(
      (item) => item.projectId === "project-001",
    )!;
  const zeroMeasure =
    result.byComparison[VARIANCE_COMPARISONS[0]].byProject.find(
      (item) => item.projectId === "project-zero",
    )!;

  assert.equal(measure.relativeVariancePercent, null);
  assert.equal(measure.materiality.relativeFlag, null);
  assert.equal(measure.materiality.absoluteFlag, false);
  assert.equal(measure.materiality.flagged, false);
  assert.equal(zeroMeasure.relativeVariancePercent, 0);
  assert.equal(zeroMeasure.materiality.relativeFlag, false);
});

test("rejects missing actuals, forecasts, comparisons, and empty inputs", () => {
  const incompleteActuals = projectInput({
    current: {
      actualsJanOct: Array(9).fill(100),
      forecastNovDec: [100, 100],
    },
  });
  const incompleteForecast = projectInput({
    current: {
      actualsJanOct: Array(10).fill(100),
      forecastNovDec: [100],
    },
  });
  const incompleteComparison = projectInput({
    comparisons: {
      [VARIANCE_COMPARISONS[0]]: Array(12).fill(100),
    } as unknown as DepreciationProjectInput["comparisons"],
  });

  expectInputError(() => analyzeDepreciationVariance([]), "EMPTY_INPUT");
  expectInputError(
    () => analyzeDepreciationVariance([incompleteActuals]),
    "MISSING_DATA",
  );
  expectInputError(
    () => analyzeDepreciationVariance([incompleteForecast]),
    "MISSING_DATA",
  );
  expectInputError(
    () => analyzeDepreciationVariance([incompleteComparison]),
    "MISSING_DATA",
  );
  expectInputError(
    () =>
      analyzeDepreciationVariance([
        projectInput({
          current: {
            actualsJanOct: [100, 100, null as unknown as number, ...Array(7).fill(100)],
            forecastNovDec: [100, 100],
          },
        }),
      ]),
    "MISSING_DATA",
  );
});

test("preserves analyst categories and summarizes by region, building, category, and project", () => {
  const projects = ANALYST_CATEGORIES.map((analystCategory, index) =>
    projectInput({
      projectId: `project-${index}`,
      project: `Project ${index}`,
      building: `Building ${index}`,
      region: ["Americas", "EMEA", "APAC"][index % 3] as
        | "Americas"
        | "EMEA"
        | "APAC",
      analystCategory,
    }),
  );
  const result = analyzeDepreciationVariance(projects);
  const summary = result.byComparison[VARIANCE_COMPARISONS[0]];

  assert.deepEqual(
    summary.byProject
      .map((item) => item.analystCategory)
      .sort(
        (left, right) =>
          ANALYST_CATEGORIES.indexOf(left) - ANALYST_CATEGORIES.indexOf(right),
      ),
    [...ANALYST_CATEGORIES],
  );
  assert.equal(summary.byRegion.length, 3);
  assert.equal(summary.byBuilding.length, 6);
  assert.equal(summary.byAnalystCategory.length, 6);
  assert.equal(summary.byRegionAndAnalystCategory.length, 6);
  assert.equal(summary.byProject.length, 6);
  assert.deepEqual(
    summary.byAnalystCategory.map((item) => item.analystCategory),
    [...ANALYST_CATEGORIES],
  );
  assert.deepEqual(
    summary.byRegionAndAnalystCategory.map(
      (item) => `${item.region}:${item.analystCategory}`,
    ),
    [
      "Americas:New Project",
      "Americas:Scope Increase/Decrease",
      "EMEA:Cancelled Project",
      "EMEA:FAR",
      "APAC:Timing Difference",
      "APAC:Others",
    ],
  );
});

test("rejects duplicate project IDs and invalid materiality thresholds", () => {
  const project = projectInput();
  expectInputError(
    () => analyzeDepreciationVariance([project, project]),
    "INVALID_INPUT",
  );
  expectInputError(
    () =>
      analyzeDepreciationVariance([project], {
        materiality: { absoluteUsd: -1 },
      }),
    "INVALID_MATERIALITY",
  );
});
