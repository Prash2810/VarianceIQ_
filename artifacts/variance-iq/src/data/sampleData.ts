export type Region = 'Americas' | 'EMEA' | 'APAC';

export const COMPARISON_OPTIONS = [
  'Current Forecast vs Prior Month Forecast',
  'Current Forecast vs Approved Budget',
] as const;

export type VarianceComparison = (typeof COMPARISON_OPTIONS)[number];

export const FY2026_DEMO_REPORTING_DATE = '31 October 2026';

export type Submission = {
  entity: string;
  region: Region;
  submittedBy: string;
  submitted: string;
  status: 'Ready for review' | 'Exception' | 'Submitted' | 'In review';
};

/**
 * Workflow-only illustrative records. They do not contain calculated
 * financial variances because workbook analysis is not connected to the UI.
 */
export const submissions: Submission[] = [
  { entity: 'North America Operations', region: 'Americas', submittedBy: 'Maya Chen', submitted: '31 Oct 2026', status: 'Ready for review' },
  { entity: 'United Kingdom Ltd.', region: 'EMEA', submittedBy: 'Oliver Grant', submitted: '31 Oct 2026', status: 'Exception' },
  { entity: 'Japan Manufacturing', region: 'APAC', submittedBy: 'Aiko Tanaka', submitted: '30 Oct 2026', status: 'Submitted' },
  { entity: 'Germany Distribution GmbH', region: 'EMEA', submittedBy: 'Lena Fischer', submitted: '30 Oct 2026', status: 'In review' },
  { entity: 'Australia Services Pty', region: 'APAC', submittedBy: 'Noah Williams', submitted: '29 Oct 2026', status: 'Ready for review' },
  { entity: 'Mexico Components S.A.', region: 'Americas', submittedBy: 'Sofia Reyes', submitted: '29 Oct 2026', status: 'Exception' },
];

export interface PriorMonthMovement {
  driver: string;
  region: Region;
  impact: number;
  confidence: 'High' | 'Medium' | 'Low';
}

/** Source movement detail for the prior-month comparison. */
export const priorMonthMovements: PriorMonthMovement[] = [
  { driver: 'Accelerated tooling placed in service', region: 'Americas', impact: 220_000, confidence: 'High' },
  { driver: 'Facility additions — Frankfurt', region: 'EMEA', impact: 139_000, confidence: 'High' },
  { driver: 'Asset retirements & disposals', region: 'Americas', impact: -83_000, confidence: 'Medium' },
  { driver: 'IT hardware refresh — Tokyo', region: 'APAC', impact: 75_000, confidence: 'Medium' },
  { driver: 'Leasehold improvements', region: 'EMEA', impact: 55_000, confidence: 'Low' },
];

/** Existing illustrative regional deltas for the approved-budget comparison. */
export const approvedBudgetVarianceByRegion: {
  region: Region;
  varianceUsd: number;
}[] = [
  { region: 'Americas', varianceUsd: 742_000 },
  { region: 'EMEA', varianceUsd: 468_000 },
  { region: 'APAC', varianceUsd: 326_000 },
];

export const currentForecastUsd = 7_420_000;

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

export const priorMonthVarianceUsd = sum(
  priorMonthMovements.map((movement) => movement.impact),
);
export const approvedBudgetVarianceUsd = sum(
  approvedBudgetVarianceByRegion.map((item) => item.varianceUsd),
);

export interface FinancialSummary {
  currentForecastUsd: number;
  comparisonForecastUsd: number;
  varianceUsd: number;
}

export function getFinancialSummary(
  comparison: VarianceComparison,
): FinancialSummary {
  const varianceUsd =
    comparison === COMPARISON_OPTIONS[0]
      ? priorMonthVarianceUsd
      : approvedBudgetVarianceUsd;

  return {
    currentForecastUsd,
    comparisonForecastUsd: currentForecastUsd - varianceUsd,
    varianceUsd,
  };
}

export function getRegionalVarianceBreakdown(
  comparison: VarianceComparison,
): { region: Region; varianceUsd: number }[] {
  if (comparison === COMPARISON_OPTIONS[1]) {
    return approvedBudgetVarianceByRegion.map((item) => ({ ...item }));
  }

  return (['Americas', 'EMEA', 'APAC'] as const).map((region) => ({
    region,
    varianceUsd: sum(
      priorMonthMovements
        .filter((movement) => movement.region === region)
        .map((movement) => movement.impact),
    ),
  }));
}

export function getVarianceForRegion(
  comparison: VarianceComparison,
  region: Region | 'All regions',
): number {
  const rows = getRegionalVarianceBreakdown(comparison);
  return sum(
    rows
      .filter((row) => region === 'All regions' || row.region === region)
      .map((row) => row.varianceUsd),
  );
}

export function getSubmissionCount(region: Region | 'All regions'): number {
  return submissions.filter(
    (submission) => region === 'All regions' || submission.region === region,
  ).length;
}

export function getExceptionCount(region: Region | 'All regions'): number {
  return submissions.filter(
    (submission) =>
      submission.status === 'Exception' &&
      (region === 'All regions' || submission.region === region),
  ).length;
}

const trendThroughNovember = [
  { month: 'Jan', current: 5.2, prior: 5.0, budget: 4.9 },
  { month: 'Feb', current: 5.3, prior: 5.1, budget: 5.0 },
  { month: 'Mar', current: 5.5, prior: 5.2, budget: 5.1 },
  { month: 'Apr', current: 5.4, prior: 5.3, budget: 5.2 },
  { month: 'May', current: 5.8, prior: 5.4, budget: 5.3 },
  { month: 'Jun', current: 6.1, prior: 5.6, budget: 5.5 },
  { month: 'Jul', current: 6.3, prior: 5.8, budget: 5.7 },
  { month: 'Aug', current: 6.2, prior: 5.9, budget: 5.8 },
  { month: 'Sep', current: 6.6, prior: 6.0, budget: 5.9 },
  { month: 'Oct', current: 6.9, prior: 6.2, budget: 6.0 },
  { month: 'Nov', current: 7.1, prior: 6.4, budget: 6.2 },
];

export const trendData = [
  ...trendThroughNovember,
  {
    month: 'Dec',
    current: currentForecastUsd / 1_000_000,
    prior: getFinancialSummary(COMPARISON_OPTIONS[0]).comparisonForecastUsd /
      1_000_000,
    budget: getFinancialSummary(COMPARISON_OPTIONS[1]).comparisonForecastUsd /
      1_000_000,
  },
];

export const auditRows = [
  { time: '31 Oct 2026 · 14:32', actor: 'Maya Chen', action: 'Workbook submitted', target: 'North America Operations' },
  { time: '31 Oct 2026 · 13:08', actor: 'Oliver Grant', action: 'Exception flagged', target: 'United Kingdom Ltd.' },
  { time: '30 Oct 2026 · 16:47', actor: 'Aiko Tanaka', action: 'Submission updated', target: 'Japan Manufacturing' },
  { time: '30 Oct 2026 · 10:21', actor: 'Lena Fischer', action: 'Review opened', target: 'Germany Distribution GmbH' },
  { time: '29 Oct 2026 · 09:14', actor: 'System sample', action: 'FY2026 workspace prepared', target: 'All regions' },
];
