export type Region = 'Americas' | 'EMEA' | 'APAC';

export type Submission = {
  entity: string;
  region: Region;
  submittedBy: string;
  submitted: string;
  amount: number;
  variance: number;
  status: 'Ready for review' | 'Exception' | 'Submitted' | 'In review';
};

export const submissions: Submission[] = [
  { entity: 'North America Operations', region: 'Americas', submittedBy: 'Maya Chen', submitted: '12 Jun 2025', amount: 18425000, variance: 342000, status: 'Ready for review' },
  { entity: 'United Kingdom Ltd.', region: 'EMEA', submittedBy: 'Oliver Grant', submitted: '11 Jun 2025', amount: 8920000, variance: -186000, status: 'Exception' },
  { entity: 'Japan Manufacturing', region: 'APAC', submittedBy: 'Aiko Tanaka', submitted: '11 Jun 2025', amount: 6410000, variance: 92000, status: 'Submitted' },
  { entity: 'Germany Distribution GmbH', region: 'EMEA', submittedBy: 'Lena Fischer', submitted: '10 Jun 2025', amount: 7210000, variance: 271000, status: 'In review' },
  { entity: 'Australia Services Pty', region: 'APAC', submittedBy: 'Noah Williams', submitted: '09 Jun 2025', amount: 4820000, variance: -143000, status: 'Ready for review' },
  { entity: 'Mexico Components S.A.', region: 'Americas', submittedBy: 'Sofia Reyes', submitted: '09 Jun 2025', amount: 3950000, variance: 118000, status: 'Exception' },
];

export const varianceRows = [
  { driver: 'Accelerated tooling placed in service', region: 'Americas' as Region, actual: 1240000, baseline: 1020000, impact: 220000, confidence: 'High' },
  { driver: 'Facility additions — Frankfurt', region: 'EMEA' as Region, actual: 760000, baseline: 621000, impact: 139000, confidence: 'High' },
  { driver: 'Asset retirements & disposals', region: 'Americas' as Region, actual: 438000, baseline: 521000, impact: -83000, confidence: 'Medium' },
  { driver: 'IT hardware refresh — Tokyo', region: 'APAC' as Region, actual: 517000, baseline: 442000, impact: 75000, confidence: 'Medium' },
  { driver: 'Leasehold improvements', region: 'EMEA' as Region, actual: 319000, baseline: 264000, impact: 55000, confidence: 'Low' },
];

export const trendData = [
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
  { month: 'Dec', current: 7.4, prior: 6.6, budget: 6.4 },
];

export const auditRows = [
  { time: '12 Jun 2025 · 14:32', actor: 'Maya Chen', action: 'Workbook submitted', target: 'North America Operations' },
  { time: '12 Jun 2025 · 13:08', actor: 'Oliver Grant', action: 'Exception flagged', target: 'United Kingdom Ltd.' },
  { time: '11 Jun 2025 · 16:47', actor: 'Aiko Tanaka', action: 'Submission updated', target: 'Japan Manufacturing' },
  { time: '11 Jun 2025 · 10:21', actor: 'Lena Fischer', action: 'Review opened', target: 'Germany Distribution GmbH' },
  { time: '10 Jun 2025 · 09:14', actor: 'System sample', action: 'FY2026 workspace prepared', target: 'All regions' },
];

