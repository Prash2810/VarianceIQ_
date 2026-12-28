import assert from 'node:assert/strict';
import test from 'node:test';
import {
  auditRows,
  approvedBudgetVarianceUsd,
  approvedBudgetVarianceByRegion,
  COMPARISON_OPTIONS,
  currentForecastUsd,
  FY2026_DEMO_REPORTING_DATE,
  getExceptionCount,
  getFinancialSummary,
  getRegionalVarianceBreakdown,
  getSubmissionCount,
  getVarianceForRegion,
  priorMonthMovements,
  priorMonthVarianceUsd,
  submissions,
  trendData,
  type Region,
} from './sampleData.ts';

test('current forecast, prior-month opening balance, movement bridge, and ending balance reconcile', () => {
  const prior = getFinancialSummary(COMPARISON_OPTIONS[0]);
  const movementTotal = priorMonthMovements.reduce(
    (sum, movement) => sum + movement.impact,
    0,
  );

  assert.equal(currentForecastUsd, 7_420_000);
  assert.equal(movementTotal, 406_000);
  assert.equal(priorMonthVarianceUsd, 406_000);
  assert.equal(prior.comparisonForecastUsd, 7_014_000);
  assert.equal(prior.comparisonForecastUsd + movementTotal, currentForecastUsd);
  assert.equal(prior.varianceUsd, movementTotal);
});

test('approved-budget regional variances reconcile to the consolidated budget comparison', () => {
  const budget = getFinancialSummary(COMPARISON_OPTIONS[1]);
  const regions = getRegionalVarianceBreakdown(COMPARISON_OPTIONS[1]);

  assert.equal(approvedBudgetVarianceUsd, 1_536_000);
  assert.equal(
    regions.reduce((sum, row) => sum + row.varianceUsd, 0),
    budget.varianceUsd,
  );
  assert.equal(budget.comparisonForecastUsd, 5_884_000);
  assert.equal(budget.currentForecastUsd, currentForecastUsd);
  assert.equal(
    approvedBudgetVarianceByRegion.reduce(
      (sum, row) => sum + row.varianceUsd,
      0,
    ),
    1_536_000,
  );
});

test('prior-month regional driver totals reconcile to the consolidated movement', () => {
  const regions = getRegionalVarianceBreakdown(COMPARISON_OPTIONS[0]);
  const expected: Record<Region, number> = {
    Americas: 137_000,
    EMEA: 194_000,
    APAC: 75_000,
  };

  for (const [region, varianceUsd] of Object.entries(expected) as [
    Region,
    number,
  ][]) {
    assert.equal(
      regions.find((row) => row.region === region)?.varianceUsd,
      varianceUsd,
    );
    assert.equal(
      getVarianceForRegion(COMPARISON_OPTIONS[0], region),
      varianceUsd,
    );
  }
  assert.equal(
    regions.reduce((sum, row) => sum + row.varianceUsd, 0),
    priorMonthVarianceUsd,
  );
});

test('consolidated trend endpoints equal the current and comparison control totals', () => {
  const yearEnd = trendData.at(-1)!;
  assert.equal(yearEnd.current * 1_000_000, currentForecastUsd);
  assert.equal(
    yearEnd.prior * 1_000_000,
    getFinancialSummary(COMPARISON_OPTIONS[0]).comparisonForecastUsd,
  );
  assert.equal(
    yearEnd.budget * 1_000_000,
    getFinancialSummary(COMPARISON_OPTIONS[1]).comparisonForecastUsd,
  );
});

test('exception counts and submission counts are derived from the same records', () => {
  assert.equal(getExceptionCount('All regions'), 2);
  assert.equal(getExceptionCount('Americas'), 1);
  assert.equal(getExceptionCount('EMEA'), 1);
  assert.equal(getExceptionCount('APAC'), 0);
  assert.equal(getSubmissionCount('All regions'), submissions.length);
  assert.equal(getSubmissionCount('Americas'), 2);
  assert.equal(getSubmissionCount('EMEA'), 2);
  assert.equal(getSubmissionCount('APAC'), 2);
  assert.equal(
    submissions.filter((submission) => submission.status === 'Exception')
      .length,
    getExceptionCount('All regions'),
  );
});

test('all displayed demonstration dates are within FY2026', () => {
  assert.match(FY2026_DEMO_REPORTING_DATE, /2026/);
  assert.ok(
    submissions.every((submission) => submission.submitted.includes('2026')),
  );
  assert.ok(auditRows.every((entry) => entry.time.includes('2026')));
});
