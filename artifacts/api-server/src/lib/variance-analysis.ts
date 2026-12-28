export const VARIANCE_COMPARISONS = [
  "Current Forecast vs Prior Month Forecast",
  "Current Forecast vs Approved Budget",
] as const;

export type VarianceComparison = (typeof VARIANCE_COMPARISONS)[number];

export const ANALYST_CATEGORIES = [
  "New Project",
  "Cancelled Project",
  "Timing Difference",
  "Scope Increase/Decrease",
  "FAR",
  "Others",
] as const;

export type AnalystCategory = (typeof ANALYST_CATEGORIES)[number];

export const VARIANCE_REGIONS = ["Americas", "EMEA", "APAC"] as const;

export type VarianceRegion = (typeof VARIANCE_REGIONS)[number];

export const DEFAULT_MATERIALITY_THRESHOLDS = {
  absoluteUsd: 10_000,
  relativePercent: 5,
} as const;

export interface DepreciationProjectInput {
  projectId: string;
  project: string;
  region: VarianceRegion;
  building: string;
  /** This analyst-entered category is carried through unchanged. */
  analystCategory: AnalystCategory;
  current: {
    /** January through October actuals, in USD. Exactly ten monthly values. */
    actualsJanOct: readonly number[];
    /** November and December forecast, in USD. Exactly two monthly values. */
    forecastNovDec: readonly number[];
  };
  /** Twelve monthly comparison values for each supported comparison. */
  comparisons: Record<VarianceComparison, readonly number[]>;
}

export interface DepreciationProjectComparisonInput
  extends Omit<DepreciationProjectInput, "comparisons"> {
  /** Twelve monthly values for the one selected comparison. */
  comparisonMonthlyValues: readonly number[];
}

export interface MaterialityThresholds {
  absoluteUsd: number;
  relativePercent: number;
}

export type VarianceClassification =
  | "Unfavourable"
  | "Favourable"
  | "No movement";

export interface VarianceMeasure {
  currentFy2026Usd: number;
  comparisonFy2026Usd: number;
  varianceUsd: number;
  classification: VarianceClassification;
  /** Signed percentage; null when a non-zero variance has a zero comparison. */
  relativeVariancePercent: number | null;
  materiality: {
    absoluteThresholdUsd: number;
    relativeThresholdPercent: number;
    absoluteFlag: boolean;
    /** Null means the comparison is zero and relative materiality is undefined. */
    relativeFlag: boolean | null;
    flagged: boolean;
  };
}

export interface RegionVarianceResult extends VarianceMeasure {
  region: VarianceRegion;
}

export interface BuildingVarianceResult extends VarianceMeasure {
  region: VarianceRegion;
  building: string;
}

export interface CategoryVarianceResult extends VarianceMeasure {
  analystCategory: AnalystCategory;
}

export interface RegionCategoryVarianceResult extends VarianceMeasure {
  region: VarianceRegion;
  analystCategory: AnalystCategory;
}

export interface ProjectVarianceResult extends VarianceMeasure {
  projectId: string;
  project: string;
  region: VarianceRegion;
  building: string;
  analystCategory: AnalystCategory;
}

export interface ComparisonAnalysisResult {
  comparison: VarianceComparison;
  total: VarianceMeasure;
  byRegion: RegionVarianceResult[];
  byBuilding: BuildingVarianceResult[];
  byAnalystCategory: CategoryVarianceResult[];
  byRegionAndAnalystCategory: RegionCategoryVarianceResult[];
  byProject: ProjectVarianceResult[];
}

export interface DepreciationVarianceAnalysis {
  fiscalYear: 2026;
  currency: "USD";
  actualMonths: readonly string[];
  forecastMonths: readonly string[];
  materialityThresholds: MaterialityThresholds;
  byComparison: Record<VarianceComparison, ComparisonAnalysisResult>;
}

export type VarianceAnalysisInputErrorCode =
  | "EMPTY_INPUT"
  | "MISSING_DATA"
  | "INVALID_INPUT"
  | "INVALID_MATERIALITY";

export class VarianceAnalysisInputError extends Error {
  public readonly code: VarianceAnalysisInputErrorCode;

  constructor(
    code: VarianceAnalysisInputErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "VarianceAnalysisInputError";
    this.code = code;
  }
}

interface ValidatedProject {
  project: Omit<DepreciationProjectInput, "comparisons">;
  currentCents: number;
  comparisonCents: Partial<Record<VarianceComparison, number>>;
}

interface InternalTotals {
  currentCents: number;
  comparisonCents: number;
}

function fail(
  code: VarianceAnalysisInputErrorCode,
  message: string,
): never {
  throw new VarianceAnalysisInputError(code, message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireText(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    fail("MISSING_DATA", `${field} is required.`);
  }
  return value;
}

function toCents(value: unknown, field: string): number {
  if (value === null || value === undefined) {
    fail("MISSING_DATA", `${field} is missing.`);
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail("INVALID_INPUT", `${field} must be a finite USD amount.`);
  }

  const scaled = value * 100;
  const cents = Math.round(scaled);
  if (
    !Number.isSafeInteger(cents) ||
    Math.abs(scaled - cents) > 1e-6
  ) {
    fail("INVALID_INPUT", `${field} must be a safe USD amount with at most two decimal places.`);
  }
  return cents;
}

function sumCents(values: readonly number[], field: string): number {
  let total = 0;
  for (const value of values) {
    total += value;
    if (!Number.isSafeInteger(total)) {
      fail("INVALID_INPUT", `${field} exceeds the safe USD calculation range.`);
    }
  }
  return total;
}

function validateMonthArray(
  value: unknown,
  expectedLength: number,
  field: string,
): number[] {
  if (!Array.isArray(value) || value.length !== expectedLength) {
    fail(
      "MISSING_DATA",
      `${field} must contain exactly ${expectedLength} monthly values.`,
    );
  }
  return value.map((amount, index) => toCents(amount, `${field}[${index}]`));
}

function validateMateriality(
  thresholds: Partial<MaterialityThresholds> | undefined,
): { values: MaterialityThresholds; absoluteCents: number } {
  const absoluteUsd =
    thresholds?.absoluteUsd ?? DEFAULT_MATERIALITY_THRESHOLDS.absoluteUsd;
  const relativePercent =
    thresholds?.relativePercent ??
    DEFAULT_MATERIALITY_THRESHOLDS.relativePercent;

  if (
    typeof absoluteUsd !== "number" ||
    !Number.isFinite(absoluteUsd) ||
    absoluteUsd < 0
  ) {
    fail(
      "INVALID_MATERIALITY",
      "The absolute materiality threshold must be a finite, non-negative USD amount.",
    );
  }
  if (
    typeof relativePercent !== "number" ||
    !Number.isFinite(relativePercent) ||
    relativePercent < 0
  ) {
    fail(
      "INVALID_MATERIALITY",
      "The relative materiality threshold must be a finite, non-negative percentage.",
    );
  }

  return {
    values: { absoluteUsd, relativePercent },
    absoluteCents: toCents(absoluteUsd, "absolute materiality threshold"),
  };
}

function validateProject(
  value: unknown,
  index: number,
  requiredComparisons: readonly VarianceComparison[],
): ValidatedProject {
  const prefix = `projects[${index}]`;
  if (!isRecord(value)) {
    fail("MISSING_DATA", `${prefix} is missing or invalid.`);
  }

  const projectId = requireText(value.projectId, `${prefix}.projectId`);
  const project = requireText(value.project, `${prefix}.project`);
  const building = requireText(value.building, `${prefix}.building`);

  if (!VARIANCE_REGIONS.includes(value.region as VarianceRegion)) {
    fail("INVALID_INPUT", `${prefix}.region must be Americas, EMEA, or APAC.`);
  }
  if (!ANALYST_CATEGORIES.includes(value.analystCategory as AnalystCategory)) {
    fail("INVALID_INPUT", `${prefix}.analystCategory is not a supported analyst category.`);
  }

  if (!isRecord(value.current)) {
    fail("MISSING_DATA", `${prefix}.current is required.`);
  }
  const actuals = validateMonthArray(
    value.current.actualsJanOct,
    10,
    `${prefix}.current.actualsJanOct`,
  );
  const forecast = validateMonthArray(
    value.current.forecastNovDec,
    2,
    `${prefix}.current.forecastNovDec`,
  );
  const currentCents = sumCents(
    [...actuals, ...forecast],
    `${prefix}.current FY2026 total`,
  );

  if (!isRecord(value.comparisons)) {
    fail("MISSING_DATA", `${prefix}.comparisons is required.`);
  }

  const suppliedComparisons = Object.keys(value.comparisons);
  if (
    suppliedComparisons.length !== requiredComparisons.length ||
    suppliedComparisons.some(
      (comparison) =>
        !requiredComparisons.includes(comparison as VarianceComparison),
    )
  ) {
    fail(
      "MISSING_DATA",
      `${prefix}.comparisons must contain exactly the selected comparison values.`,
    );
  }

  const comparisonCents: Partial<Record<VarianceComparison, number>> = {};
  for (const comparison of requiredComparisons) {
    const monthlyValues = validateMonthArray(
      value.comparisons[comparison],
      12,
      `${prefix}.comparisons["${comparison}"]`,
    );
    comparisonCents[comparison] = sumCents(
      monthlyValues,
      `${prefix} ${comparison} FY2026 total`,
    );
  }

  const projectDetails: Omit<DepreciationProjectInput, "comparisons"> = {
    projectId,
    project,
    region: value.region as VarianceRegion,
    building,
    analystCategory: value.analystCategory as AnalystCategory,
    current: {
      actualsJanOct: value.current.actualsJanOct as readonly number[],
      forecastNovDec: value.current.forecastNovDec as readonly number[],
    },
  };

  return { project: projectDetails, currentCents, comparisonCents };
}

function getMeasure(
  totals: InternalTotals,
  thresholds: MaterialityThresholds,
  absoluteThresholdCents: number,
): VarianceMeasure {
  const varianceCents = totals.currentCents - totals.comparisonCents;
  const relativeVariancePercent =
    totals.comparisonCents === 0
      ? varianceCents === 0
        ? 0
        : null
      : (varianceCents / Math.abs(totals.comparisonCents)) * 100;
  const absoluteFlag = Math.abs(varianceCents) >= absoluteThresholdCents;
  const relativeFlag =
    relativeVariancePercent === null
      ? null
      : Math.abs(relativeVariancePercent) >= thresholds.relativePercent;

  return {
    currentFy2026Usd: totals.currentCents / 100,
    comparisonFy2026Usd: totals.comparisonCents / 100,
    varianceUsd: varianceCents / 100,
    classification:
      varianceCents > 0
        ? "Unfavourable"
        : varianceCents < 0
          ? "Favourable"
          : "No movement",
    relativeVariancePercent,
    materiality: {
      absoluteThresholdUsd: thresholds.absoluteUsd,
      relativeThresholdPercent: thresholds.relativePercent,
      absoluteFlag,
      relativeFlag,
      flagged: absoluteFlag || relativeFlag === true,
    },
  };
}

function sumTotals(entries: readonly InternalTotals[]): InternalTotals {
  return {
    currentCents: sumCents(
      entries.map((entry) => entry.currentCents),
      "Grouped current FY2026 total",
    ),
    comparisonCents: sumCents(
      entries.map((entry) => entry.comparisonCents),
      "Grouped comparison FY2026 total",
    ),
  };
}

function groupBy<T>(
  entries: readonly T[],
  keyOf: (entry: T) => string,
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const entry of entries) {
    const key = keyOf(entry);
    const group = groups.get(key);
    if (group) {
      group.push(entry);
    } else {
      groups.set(key, [entry]);
    }
  }
  return groups;
}

function compareRegions(left: VarianceRegion, right: VarianceRegion): number {
  return VARIANCE_REGIONS.indexOf(left) - VARIANCE_REGIONS.indexOf(right);
}

function validateProjects(
  projects: readonly unknown[],
  requiredComparisons: readonly VarianceComparison[],
): ValidatedProject[] {
  if (!Array.isArray(projects) || projects.length === 0) {
    fail("EMPTY_INPUT", "At least one complete project input is required.");
  }

  const seenProjectIds = new Set<string>();
  return projects.map((project, index) => {
    const validated = validateProject(project, index, requiredComparisons);
    if (seenProjectIds.has(validated.project.projectId)) {
      fail(
        "INVALID_INPUT",
        `Duplicate projectId "${validated.project.projectId}" would double-count a project.`,
      );
    }
    seenProjectIds.add(validated.project.projectId);
    return validated;
  });
}

function buildComparisonResult(
  validatedProjects: readonly ValidatedProject[],
  comparison: VarianceComparison,
  thresholds: MaterialityThresholds,
  absoluteThresholdCents: number,
): ComparisonAnalysisResult {
  const entries = validatedProjects.map((validated) => {
    const comparisonCents = validated.comparisonCents[comparison];
    if (comparisonCents === undefined) {
      fail("MISSING_DATA", `Missing monthly values for ${comparison}.`);
    }
    return {
      project: validated.project,
      currentCents: validated.currentCents,
      comparisonCents,
    };
  });
  const asTotals = (entry: InternalTotals): InternalTotals => ({
    currentCents: entry.currentCents,
    comparisonCents: entry.comparisonCents,
  });

  const regionGroups = groupBy(entries, (entry) => entry.project.region);
  const byRegion = [...regionGroups.entries()]
    .map(([region, group]) => ({
      region: region as VarianceRegion,
      ...getMeasure(
        sumTotals(group.map(asTotals)),
        thresholds,
        absoluteThresholdCents,
      ),
    }))
    .sort((left, right) => compareRegions(left.region, right.region));

  const buildingGroups = groupBy(
    entries,
    (entry) => `${entry.project.region}\u0000${entry.project.building}`,
  );
  const byBuilding = [...buildingGroups.values()]
    .map((group) => {
      const first = group[0]!;
      return {
        region: first.project.region,
        building: first.project.building,
        ...getMeasure(
          sumTotals(group.map(asTotals)),
          thresholds,
          absoluteThresholdCents,
        ),
      };
    })
    .sort(
      (left, right) =>
        compareRegions(left.region, right.region) ||
        left.building.localeCompare(right.building),
    );

  const categoryGroups = groupBy(
    entries,
    (entry) => entry.project.analystCategory,
  );
  const byAnalystCategory = [...categoryGroups.entries()]
    .map(([analystCategory, group]) => ({
      analystCategory: analystCategory as AnalystCategory,
      ...getMeasure(
        sumTotals(group.map(asTotals)),
        thresholds,
        absoluteThresholdCents,
      ),
    }))
    .sort(
      (left, right) =>
        ANALYST_CATEGORIES.indexOf(left.analystCategory) -
        ANALYST_CATEGORIES.indexOf(right.analystCategory),
    );

  const regionCategoryGroups = groupBy(
    entries,
    (entry) =>
      `${entry.project.region}\u0000${entry.project.analystCategory}`,
  );
  const byRegionAndAnalystCategory = [...regionCategoryGroups.entries()]
    .map(([key, group]) => {
      const [region, analystCategory] = key.split("\u0000") as [
        VarianceRegion,
        AnalystCategory,
      ];
      return {
        region,
        analystCategory,
        ...getMeasure(
          sumTotals(group.map(asTotals)),
          thresholds,
          absoluteThresholdCents,
        ),
      };
    })
    .sort(
      (left, right) =>
        compareRegions(left.region, right.region) ||
        ANALYST_CATEGORIES.indexOf(left.analystCategory) -
          ANALYST_CATEGORIES.indexOf(right.analystCategory),
    );

  const byProject = entries
    .map(({ project, ...totals }) => ({
      projectId: project.projectId,
      project: project.project,
      region: project.region,
      building: project.building,
      analystCategory: project.analystCategory,
      ...getMeasure(totals, thresholds, absoluteThresholdCents),
    }))
    .sort(
      (left, right) =>
        compareRegions(left.region, right.region) ||
        left.building.localeCompare(right.building) ||
        left.project.localeCompare(right.project) ||
        left.projectId.localeCompare(right.projectId),
    );

  return {
    comparison,
    total: getMeasure(
      sumTotals(entries.map(asTotals)),
      thresholds,
      absoluteThresholdCents,
    ),
    byRegion,
    byBuilding,
    byAnalystCategory,
    byRegionAndAnalystCategory,
    byProject,
  };
}

/**
 * Deterministically compares supplied FY2026 project inputs.
 *
 * Current FY2026 is January–October actuals plus November–December forecast.
 * Each comparison baseline is its supplied twelve-month FY2026 total. This
 * function never supplies missing values, reads files, persists data, or uses AI.
 */
export function analyzeDepreciationVariance(
  projects: readonly DepreciationProjectInput[],
  options: {
    materiality?: Partial<MaterialityThresholds>;
  } = {},
): DepreciationVarianceAnalysis {
  const { values: thresholds, absoluteCents: absoluteThresholdCents } =
    validateMateriality(options.materiality);
  const validatedProjects = validateProjects(projects, VARIANCE_COMPARISONS);

  const byComparison = {} as Record<
    VarianceComparison,
    ComparisonAnalysisResult
  >;

  for (const comparison of VARIANCE_COMPARISONS) {
    byComparison[comparison] = buildComparisonResult(
      validatedProjects,
      comparison,
      thresholds,
      absoluteThresholdCents,
    );
  }

  return {
    fiscalYear: 2026,
    currency: "USD",
    actualMonths: [
      "January",
      "February",
      "March",
      "April",
      "May",
      "June",
      "July",
      "August",
      "September",
      "October",
    ],
    forecastMonths: ["November", "December"],
    materialityThresholds: thresholds,
    byComparison,
  };
}

/**
 * Runs the same deterministic calculation for exactly one selected comparison.
 * The input requires only that comparison's monthly baseline values.
 */
export function analyzeDepreciationVarianceForComparison(
  projects: readonly DepreciationProjectComparisonInput[],
  comparison: VarianceComparison,
  options: {
    materiality?: Partial<MaterialityThresholds>;
  } = {},
): ComparisonAnalysisResult {
  if (!VARIANCE_COMPARISONS.includes(comparison)) {
    fail("INVALID_INPUT", "The selected comparison is not supported.");
  }

  const { values: thresholds, absoluteCents: absoluteThresholdCents } =
    validateMateriality(options.materiality);
  const normalizedProjects = projects.map((project) => ({
    projectId: project.projectId,
    project: project.project,
    region: project.region,
    building: project.building,
    analystCategory: project.analystCategory,
    current: project.current,
    comparisons: {
      [comparison]: project.comparisonMonthlyValues,
    },
  }));
  const validatedProjects = validateProjects(normalizedProjects, [comparison]);

  return buildComparisonResult(
    validatedProjects,
    comparison,
    thresholds,
    absoluteThresholdCents,
  );
}
