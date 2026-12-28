import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import {
  Activity, AlertCircle, ArrowDownRight, ArrowRight, ArrowUpRight, Bell,
  BookOpenCheck, Boxes, BriefcaseBusiness, Check, ChevronDown, ChevronRight,
  CircleHelp, ClipboardCheck, Clock3, FileClock, FileSpreadsheet, Filter,
  LayoutDashboard, LockKeyhole, Menu, Search, ShieldCheck, Upload, Users,
  X,
} from 'lucide-react';
import { Link, Route, Switch, useLocation, Router as WouterRouter } from 'wouter';
import { RegionChart, TrendChart, VarianceBridge } from '@/components/VarianceCharts';
import {
  auditRows,
  COMPARISON_OPTIONS,
  FY2026_DEMO_REPORTING_DATE,
  getExceptionCount,
  getFinancialSummary,
  getRegionalVarianceBreakdown,
  getSubmissionCount,
  getVarianceForRegion,
  priorMonthMovements,
  submissions,
  type Region,
  type Submission,
  type VarianceComparison,
} from '@/data/sampleData';

type Role = 'analyst' | 'admin';
type PageKey = 'overview' | 'upload' | 'analysis' | 'approvals' | 'submissions' | 'regional' | 'exceptions' | 'audit';
const ROUTES: Record<Role, { key: PageKey; label: string; path: string; icon: typeof LayoutDashboard }[]> = {
  analyst: [
    { key: 'overview', label: 'Overview', path: '/analyst/overview', icon: LayoutDashboard },
    { key: 'upload', label: 'Upload Workbook', path: '/analyst/upload', icon: Upload },
    { key: 'analysis', label: 'Variance Analysis', path: '/analyst/analysis', icon: Activity },
    { key: 'approvals', label: 'Review & Approvals', path: '/analyst/approvals', icon: ClipboardCheck },
  ],
  admin: [
    { key: 'overview', label: 'Overview', path: '/admin/overview', icon: LayoutDashboard },
    { key: 'submissions', label: 'Submissions', path: '/admin/submissions', icon: FileSpreadsheet },
    { key: 'regional', label: 'Regional Summary', path: '/admin/regional', icon: Boxes },
    { key: 'exceptions', label: 'Exceptions', path: '/admin/exceptions', icon: AlertCircle },
    { key: 'audit', label: 'Audit History', path: '/admin/audit', icon: FileClock },
  ],
};

const fmtUSD = (amount: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(amount);
const fmtVarianceUSD = (amount: number) => amount > 0 ? `+${fmtUSD(amount)}` : amount < 0 ? `−${fmtUSD(Math.abs(amount))}` : fmtUSD(0);
const fmtMillions = (amount: number) => `${amount < 0 ? '−' : ''}$${(Math.abs(amount) / 1_000_000).toFixed(2)}M`;
const fmtVarianceMillions = (amount: number) => `${amount > 0 ? '+' : amount < 0 ? '−' : ''}$${(Math.abs(amount) / 1_000_000).toFixed(2)}M`;
const filteredByRegion = <T extends { region: Region }>(rows: T[], region: Region | 'All regions') => region === 'All regions' ? rows : rows.filter((row) => row.region === region);

function RoleSelection() {
  const [, setLocation] = useLocation();
  return (
    <main className="role-screen">
      <div className="role-topline">
        <BrandMark />
        <span className="workspace-label"><span className="live-dot" />FY2026 planning workspace</span>
      </div>
      <div className="role-layout">
        <section className="role-copy fade-in">
          <div className="eyebrow light-eyebrow">FINANCE · DEPRECIATION</div>
          <h1>Trace the change.<br /><span>Trust the number.</span></h1>
          <p>A focused workspace for FY2026 depreciation variance review, regional submissions and exception follow-through.</p>
          <div className="role-proof">
            <div className="proof-mark"><ShieldCheck size={18} /></div>
            <div><strong>Built for a clear audit trail</strong><span>Consistent views across regions and review roles.</span></div>
          </div>
          <div className="role-metric-line">
            <div><strong>03</strong><span>Regions</span></div><div><strong>USD</strong><span>Reporting currency</span></div><div><strong>FY26</strong><span>Planning cycle</span></div>
          </div>
        </section>
        <section className="role-pick fade-in" aria-label="Choose a role">
          <div className="role-pick-heading"><span className="eyebrow">SELECT YOUR WORKSPACE</span><h2>How are you working today?</h2><p>Choose a view to continue. You can switch roles at any time.</p></div>
          <button className="role-card" onClick={() => setLocation('/analyst/overview')} data-testid="button-select-analyst">
            <div className="role-card-icon"><BriefcaseBusiness size={20} /></div><div className="role-card-content"><strong>Analyst</strong><span>Build the story behind a variance. Review workbook submissions, drivers and approval status.</span><div className="role-card-meta">4 WORKSPACE AREAS <span><ArrowRight size={14} /></span></div></div>
          </button>
          <button className="role-card role-card-admin" onClick={() => setLocation('/admin/overview')} data-testid="button-select-admin">
            <div className="role-card-icon"><Users size={20} /></div><div className="role-card-content"><strong>Admin / Regional Consolidator</strong><span>See submission health across regions, focus exceptions and inspect activity history.</span><div className="role-card-meta">5 WORKSPACE AREAS <span><ArrowRight size={14} /></span></div></div>
          </button>
          <div className="role-disclaimer"><LockKeyhole size={14} /> Demonstration workspace · sample data only</div>
        </section>
      </div>
      <div className="role-footer"><span>VarianceIQ <span className="footer-separator">/</span> FY2026</span><span>ILLUSTRATIVE DATA · USD</span></div>
    </main>
  );
}

function BrandMark() {
  return <div className="brand-lockup"><div className="brand-symbol"><span /><span /><span /></div><span className="brand-name">Variance<span>IQ</span></span></div>;
}

function Sidebar({ role, page, region, onMenu }: { role: Role; page: PageKey; region: Region | 'All regions'; onMenu?: () => void }) {
  const [, setLocation] = useLocation();
  const links = ROUTES[role];
  return (
    <aside className="sidebar">
      <Link href="/" className="sidebar-brand" data-testid="link-home"><BrandMark /><span className="sidebar-collapse"><ChevronDown size={13} /></span></Link>
      <div className="sidebar-workspace"><div className="workspace-avatar">F</div><div><strong>Finance workspace</strong><span>FY2026 · Consolidated</span></div><ChevronDown size={14} /></div>
      <div className="nav-label">WORKSPACE</div>
      <nav className="side-nav" aria-label={`${role} navigation`}>
        {links.map(({ key, label, path, icon: Icon }) => (
          <Link href={path} key={key} onClick={onMenu} className={`nav-link ${page === key ? 'active' : ''}`} data-testid={`link-nav-${key}`}>
            <Icon size={17} strokeWidth={1.8} /><span>{label}</span>
            {key === 'exceptions' && <span className="nav-count">{getExceptionCount(region)}</span>}
          </Link>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-cycle"><span className="cycle-icon"><Clock3 size={15} /></span><div><span>ACTIVE CYCLE</span><strong>FY2026</strong></div><span className="cycle-dot" /></div>
        <div className="sidebar-user"><div className="user-avatar">{role === 'analyst' ? 'MC' : 'JR'}</div><div className="user-lines"><strong>{role === 'analyst' ? 'Maya Chen' : 'Jordan Reed'}</strong><span>{role === 'analyst' ? 'FP&A Analyst' : 'Regional Consolidator'}</span></div><button aria-label="Switch role" onClick={() => setLocation('/')} className="user-more" data-testid="button-switch-role"><ChevronDown size={15} /></button></div>
      </div>
    </aside>
  );
}

function Workspace({ page, role }: { page: PageKey; role: Role }) {
  const [region, setRegion] = useState<Region | 'All regions'>('All regions');
  const [comparison, setComparison] = useState<VarianceComparison>(COMPARISON_OPTIONS[0]);
  const [mobileNav, setMobileNav] = useState(false);
  const [activeKpi, setActiveKpi] = useState<string | null>(null);
  const [noticePanel, setNoticePanel] = useState<'help' | 'notifications' | null>(null);
  const activeLink = ROUTES[role].find((item) => item.key === page);
  const title = activeLink?.label ?? 'Overview';
  return (
    <div className="app-shell">
      {mobileNav && <button className="mobile-overlay" aria-label="Close navigation" onClick={() => setMobileNav(false)} data-testid="button-close-menu" />}
      <Sidebar role={role} page={page} region={region} onMenu={() => setMobileNav(false)} />
      <main className={`workspace-main ${mobileNav ? 'nav-open' : ''}`}>
        <header className="topbar">
          <button className="mobile-menu" onClick={() => setMobileNav(!mobileNav)} aria-label="Toggle navigation" data-testid="button-toggle-menu">{mobileNav ? <X size={20} /> : <Menu size={20} />}</button>
          <div className="breadcrumb"><span>FY2026</span><ChevronRight size={14} /><strong>{title}</strong></div>
          <div className="topbar-actions"><span className="demo-label"><span className="demo-dot" />Sample workspace</span><button className="icon-button" aria-label="Help" onClick={() => setNoticePanel(noticePanel === 'help' ? null : 'help')} data-testid="button-help"><CircleHelp size={18} /></button><button className="icon-button notification-button" aria-label="Notifications" onClick={() => setNoticePanel(noticePanel === 'notifications' ? null : 'notifications')} data-testid="button-notifications"><Bell size={18} /><i /></button><div className="topbar-avatar">{role === 'analyst' ? 'MC' : 'JR'}</div></div>
        </header>
        {noticePanel && <div className="notice-popover" data-testid={`panel-${noticePanel}`}><button className="notice-close" onClick={() => setNoticePanel(null)} aria-label="Close panel" data-testid="button-close-notice"><X size={14} /></button><div className="eyebrow">{noticePanel === 'help' ? 'WORKSPACE GUIDE' : 'ACTIVITY'}</div><strong>{noticePanel === 'help' ? 'VarianceIQ demo workspace' : 'You’re up to date'}</strong><span>{noticePanel === 'help' ? 'Use the region and comparison filters to explore illustrative FY2026 USD figures. Upload, AI analysis and approvals are not connected.' : 'There are no live notifications in this sample-only workspace.'}</span></div>}
        <div className="content-area">
          <div className="page-heading">
            <div><div className="heading-kicker">{role === 'analyst' ? 'ANALYST WORKSPACE' : 'CONSOLIDATION DESK'} <span>·</span> FY2026</div><h1>{title}</h1><p>{pageDescription(page, role)}</p></div>
            <div className="page-heading-meta"><span className="updated-label"><Clock3 size={13} /> Updated {FY2026_DEMO_REPORTING_DATE}</span><span className="illustrative-tag">ILLUSTRATIVE SAMPLE DATA</span></div>
          </div>
          <div className="global-filters">
            <div className="filter-group"><label htmlFor="region-filter"><Filter size={14} /> REGION</label><select id="region-filter" value={region} onChange={(event) => setRegion(event.target.value as Region | 'All regions')} data-testid="select-region-filter"><option>All regions</option><option>Americas</option><option>EMEA</option><option>APAC</option></select></div>
            <div className="filter-separator" />
            <div className="filter-group comparison-filter"><label htmlFor="comparison-filter">COMPARE</label><select id="comparison-filter" value={comparison} onChange={(event) => setComparison(event.target.value as VarianceComparison)} data-testid="select-comparison"><option>{COMPARISON_OPTIONS[0]}</option><option>{COMPARISON_OPTIONS[1]}</option></select></div>
            <div className="filter-context"><span className="filter-context-dot" /> Currency <strong>USD</strong><span className="filter-context-divider" /> Period <strong>FY2026</strong></div>
          </div>
          <PageContent page={page} role={role} region={region} comparison={comparison} activeKpi={activeKpi} setActiveKpi={setActiveKpi} setRegion={setRegion} />
          <footer className="workspace-footer"><span>VarianceIQ <i>·</i> FY2026 depreciation analysis</span><span>Illustrative sample data only <i>·</i> USD</span></footer>
        </div>
      </main>
    </div>
  );
}

function pageDescription(page: PageKey, role: Role) {
  const descriptions: Record<PageKey, string> = {
    overview: role === 'analyst' ? 'A clear view of your forecast, movement and review queue.' : 'Regional coverage, submission health and the exceptions that need attention.',
    upload: 'Prepare a regional submission for the FY2026 depreciation review.',
    analysis: 'Trace forecast movement against your selected comparison baseline.',
    approvals: 'Review status and outstanding actions for submitted workbooks.',
    submissions: 'Track incoming regional workbooks and their current status.',
    regional: 'Compare variance exposure across the Americas, EMEA and APAC.',
    exceptions: 'Investigate the items outside expected review thresholds.',
    audit: 'A chronological record of activity in this illustrative workspace.',
  };
  return descriptions[page];
}

function PageContent({ page, role, region, comparison, activeKpi, setActiveKpi, setRegion }: {
  page: PageKey; role: Role; region: Region | 'All regions'; comparison: VarianceComparison;
  activeKpi: string | null; setActiveKpi: (key: string | null) => void;
  setRegion: (region: Region | 'All regions') => void;
}) {
  if (page === 'upload') return <UploadPage />;
  if (page === 'approvals') return <ApprovalsPage region={region} />;
  if (page === 'submissions') return <SubmissionsPage region={region} />;
  if (page === 'regional') return <RegionalPage region={region} comparison={comparison} onSelect={setRegion} />;
  if (page === 'exceptions') return <ExceptionsPage region={region} />;
  if (page === 'audit') return <AuditPage />;
  if (page === 'analysis') return <AnalysisPage region={region} comparison={comparison} onSelect={setRegion} />;
  return <OverviewPage role={role} region={region} comparison={comparison} activeKpi={activeKpi} setActiveKpi={setActiveKpi} onRegionSelect={setRegion} />;
}

function KpiCard({ label, value, detail, trend, tone, active, onClick, id }: { label: string; value: string; detail: string; trend?: string; tone?: string; active?: boolean; onClick: () => void; id: string }) {
  return (
    <button onClick={onClick} className={`kpi-card ${active ? 'kpi-active' : ''}`} data-testid={`card-kpi-${id}`}>
      <span className="kpi-topline"><span>{label}</span><span className={`kpi-spark ${tone ?? ''}`}>{trend ? trend.startsWith('−') ? <ArrowDownRight size={14} /> : <ArrowUpRight size={14} /> : <ChevronRight size={14} />}</span></span>
      <strong className="kpi-value mono" data-testid={`value-kpi-${id}`}>{value}</strong>
      <span className="kpi-detail">{detail}</span>
    </button>
  );
}

function OverviewPage({ role, region, comparison, activeKpi, setActiveKpi, onRegionSelect }: { role: Role; region: Region | 'All regions'; comparison: VarianceComparison; activeKpi: string | null; setActiveKpi: (key: string | null) => void; onRegionSelect: (region: Region | 'All regions') => void }) {
  const visibleSubs = filteredByRegion(submissions, region);
  const exceptions = getExceptionCount(region);
  const ready = visibleSubs.filter((s) => s.status === 'Ready for review').length;
  const financialSummary = getFinancialSummary(comparison);
  const changePercent = financialSummary.comparisonForecastUsd === 0
    ? null
    : (financialSummary.varianceUsd / Math.abs(financialSummary.comparisonForecastUsd)) * 100;
  const comparisonLabel = comparison === COMPARISON_OPTIONS[0] ? 'prior month forecast' : 'approved budget';
  const cardDefs = [
    { id: 'forecast', label: 'Current forecast', value: fmtMillions(financialSummary.currentForecastUsd), detail: 'FY2026 · USD · consolidated', trend: '' },
    { id: 'variance', label: 'Variance to baseline', value: fmtVarianceMillions(financialSummary.varianceUsd), detail: `vs ${comparisonLabel} · consolidated`, trend: changePercent === null ? '' : `${changePercent > 0 ? '+' : ''}${changePercent.toFixed(1)}% vs baseline` },
    { id: 'submissions', label: 'Submissions received', value: `${visibleSubs.length}`, detail: `${region === 'All regions' ? 'All regions' : region} · FY2026`, trend: '' },
    { id: 'exceptions', label: 'Open exceptions', value: `${exceptions}`, detail: `${ready} ready for review`, trend: 'Needs attention', tone: 'warning' },
  ];
  const activeTitle = activeKpi ? cardDefs.find((k) => k.id === activeKpi)?.label : null;
  const tableSubs = activeKpi === 'exceptions' ? visibleSubs.filter((s) => s.status === 'Exception') : visibleSubs.slice(0, 4);
  return <div className="page-stack fade-in">
    <div className="kpi-grid">{cardDefs.map((card) => <KpiCard key={card.id} {...card} active={activeKpi === card.id} onClick={() => setActiveKpi(activeKpi === card.id ? null : card.id)} id={card.id} />)}</div>
    {activeTitle && <div className="active-kpi-context" data-testid="status-kpi-filter"><span><Search size={14} /> View focus: <strong>{activeTitle}</strong></span><button onClick={() => setActiveKpi(null)} data-testid="button-clear-kpi-filter">Clear focus <X size={13} /></button></div>}
    <div className="dashboard-grid">
      <TrendChart region={region} comparison={comparison} />
      <RegionChart region={region} comparison={comparison} onSelect={onRegionSelect} />
    </div>
    <div className="lower-grid">
      <section className="panel table-panel">
        <div className="panel-heading"><div><div className="eyebrow">REGIONAL WORKBOOKS · FY2026</div><h2>{activeKpi === 'exceptions' ? 'Exception queue' : 'Recent submissions'}</h2></div><Link href={role === 'admin' ? '/admin/submissions' : '/analyst/approvals'} className="text-link" data-testid="link-view-all-submissions">View all <ArrowRight size={14} /></Link></div>
        <SubmissionTable rows={tableSubs} compact />
      </section>
      <VarianceBridge />
    </div>
    <div className="sample-notice"><ShieldCheck size={16} /><span><strong>Sample data, clearly marked.</strong> Figures, entities and activity in this demonstration are illustrative and do not represent actual company records.</span></div>
  </div>;
}

function SubmissionTable({ rows, compact = false }: { rows: Submission[]; compact?: boolean }) {
  if (!rows.length) return <EmptyState title="No matching submissions" detail="Try a different region filter to see the illustrative sample records." />;
  return <div className="table-scroll scrollbar-thin"><table className={`data-table ${compact ? 'compact-table' : ''}`}><thead><tr><th>ENTITY</th><th>REGION</th>{!compact && <th>SUBMITTED BY</th>}<th>ANALYSIS</th><th>STATUS</th></tr></thead><tbody>
    {rows.map((row) => {
      const rowId = row.entity.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      return <tr key={row.entity} data-testid={`row-submission-${rowId}`}><td><strong className="entity-name">{row.entity}</strong>{!compact && <span className="cell-subtext">Received {row.submitted}</span>}</td><td><span className="region-pill">{row.region}</span></td>{!compact && <td>{row.submittedBy}</td>}<td><span className="cell-subtext">Not analyzed</span></td><td><StatusBadge status={row.status} id={rowId} /></td></tr>;
    })}
  </tbody></table></div>;
}

function StatusBadge({ status, id }: { status: Submission['status']; id?: string }) {
  const statusClass: Record<Submission['status'], string> = { 'Ready for review': 'ready', Exception: 'exception', Submitted: 'submitted', 'In review': 'review' };
  return <span className={`status-badge status-${statusClass[status]}`} data-testid={`status-${status.toLowerCase().replace(/\s+/g, '-')}${id ? `-${id}` : ''}`}><i />{status}</span>;
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="empty-state" data-testid="state-empty"><div className="empty-icon"><Search size={19} /></div><strong>{title}</strong><span>{detail}</span></div>;
}

function AnalysisPage({ region, comparison, onSelect }: { region: Region | 'All regions'; comparison: VarianceComparison; onSelect: (region: Region | 'All regions') => void }) {
  const isPriorMonth = comparison === COMPARISON_OPTIONS[0];
  const movementRows = filteredByRegion(priorMonthMovements, region);
  const budgetRows = getRegionalVarianceBreakdown(COMPARISON_OPTIONS[1])
    .filter((row) => region === 'All regions' || row.region === region);
  const selectedVariance = getVarianceForRegion(comparison, region);
  return <div className="page-stack fade-in">
    <div className="analysis-intro panel">
      <div className="analysis-intro-icon"><Activity size={19} /></div><div><div className="eyebrow">VARIANCE REVIEW · FY2026</div><h2>{comparison}</h2><p>Compare the current depreciation forecast with the selected baseline. Detailed rows are limited to available illustrative source data.</p></div>
      <div className="analysis-total"><span>{region === 'All regions' ? 'Consolidated variance · USD' : `${region} variance · USD`}</span><strong className="mono">{fmtVarianceUSD(selectedVariance)}</strong></div>
    </div>
    <div className="dashboard-grid"><TrendChart region={region} comparison={comparison} /><RegionChart region={region} comparison={comparison} onSelect={onSelect} /></div>
    <section className="panel table-panel detail-table-panel">
      <div className="panel-heading"><div><div className="eyebrow">{isPriorMonth ? 'PRIOR MONTH MOVEMENT DETAIL' : 'APPROVED BUDGET REGIONAL DETAIL'}</div><h2>{isPriorMonth ? 'Variance drivers' : 'Budget variance by region'}</h2></div><span className="unit-label">USD · FY2026</span></div>
      {isPriorMonth
        ? <div className="table-scroll scrollbar-thin"><table className="data-table"><thead><tr><th>DRIVER</th><th>REGION</th><th>VARIANCE · USD</th><th>CONFIDENCE</th></tr></thead><tbody>{movementRows.map((row, i) => <tr key={row.driver} data-testid={`row-driver-${i}`}><td><strong className="entity-name">{row.driver}</strong></td><td><span className="region-pill">{row.region}</span></td><td className={`mono ${row.impact < 0 ? 'negative' : 'positive'}`}>{fmtVarianceUSD(row.impact)}</td><td><span className={`confidence confidence-${row.confidence.toLowerCase()}`}>{row.confidence}</span></td></tr>)}</tbody></table></div>
        : <div className="table-scroll scrollbar-thin"><table className="data-table"><thead><tr><th>REGION</th><th>COMPARISON</th><th>VARIANCE · USD</th><th>SOURCE</th></tr></thead><tbody>{budgetRows.map((row, i) => <tr key={row.region} data-testid={`row-budget-region-${i}`}><td><strong className="entity-name">{row.region}</strong></td><td>Current forecast vs approved budget</td><td className={`mono ${row.varianceUsd < 0 ? 'negative' : 'positive'}`}>{fmtVarianceUSD(row.varianceUsd)}</td><td>Illustrative regional total</td></tr>)}</tbody></table></div>}
    </section>
    <div className="boundary-callout"><AlertCircle size={17} /><div><strong>Analysis service not connected</strong><span>These driver narratives are sample records. AI-powered workbook analysis is not implemented in this demo.</span></div></div>
  </div>;
}

function UploadPage() {
  return <div className="page-stack fade-in">
    <div className="upload-layout">
      <section className="panel upload-panel">
        <div className="panel-heading"><div><div className="eyebrow">FY2026 WORKBOOK INTAKE</div><h2>Submit a regional workbook</h2></div><span className="step-counter">01 <span>/ 03</span></span></div>
        <div className="upload-dropzone" data-testid="upload-dropzone"><div className="upload-icon"><FileSpreadsheet size={23} /></div><strong>Workbook upload is not enabled</strong><span>File intake is not connected in this demo. No files will be uploaded or stored.</span><button className="button-primary" disabled data-testid="button-upload-workbook"><Upload size={15} /> Upload workbook <span className="disabled-label">Unavailable</span></button><small>Excel workbook · .xlsx or .xls</small></div>
        <div className="intake-fields">
          <div className="field-label">REPORTING PERIOD <span>Required</span></div><div className="field-display"><Clock3 size={15} /> FY2026 <ChevronDown size={15} /></div>
          <div className="field-label">REGION <span>Sample selection</span></div><div className="field-display"><span className="field-region-dot" /> Select a region <ChevronDown size={15} /></div>
        </div>
      </section>
      <aside className="panel upload-guidance"><div className="guidance-mark"><BookOpenCheck size={18} /></div><div className="eyebrow">SUBMISSION NOTES</div><h2>Before you begin</h2><ul><li><span>01</span><p>Use the approved FY2026 depreciation workbook template.</p></li><li><span>02</span><p>Confirm entity, useful life and in-service date fields are complete.</p></li><li><span>03</span><p>Regional review and approval workflows are not persisted in this demo.</p></li></ul><div className="guidance-foot"><LockKeyhole size={14} /> No files are sent to a server.</div></aside>
    </div>
    <div className="boundary-callout"><AlertCircle size={17} /><div><strong>Upload is a visual placeholder</strong><span>Workbook upload, storage and automated analysis are not implemented. This screen does not accept, transmit or save files.</span></div></div>
    <section className="panel table-panel"><div className="panel-heading"><div><div className="eyebrow">RECENT ACTIVITY</div><h2>Latest sample submissions</h2></div><span className="sample-chip">Illustrative records</span></div><SubmissionTable rows={submissions.slice(0, 3)} compact /></section>
  </div>;
}

function ApprovalsPage({ region }: { region: Region | 'All regions' }) {
  const rows = filteredByRegion(submissions, region);
  return <div className="page-stack fade-in">
    <div className="review-summary panel"><div className="review-summary-copy"><div className="eyebrow">REVIEW QUEUE · FY2026</div><h2>Review status at a glance</h2><p>Sample statuses only. Actions are not saved or persisted.</p></div><div className="review-stat"><strong>{rows.filter((r) => r.status === 'Ready for review').length}</strong><span>Ready for review</span></div><div className="review-stat"><strong>{rows.filter((r) => r.status === 'In review').length}</strong><span>In review</span></div><div className="review-stat"><strong>{rows.filter((r) => r.status === 'Exception').length}</strong><span>Exceptions</span></div></div>
    <section className="panel table-panel"><div className="panel-heading"><div><div className="eyebrow">REGIONAL SUBMISSIONS</div><h2>Review & approvals</h2></div><span className="sample-chip">Illustrative sample data</span></div><div className="table-scroll scrollbar-thin"><table className="data-table"><thead><tr><th>ENTITY</th><th>REGION</th><th>SUBMITTED BY</th><th>RECEIVED</th><th>ANALYSIS</th><th>STATUS</th><th>NEXT ACTION</th></tr></thead><tbody>{rows.map((row) => { const id = row.entity.toLowerCase().replace(/[^a-z0-9]+/g, '-'); return <tr key={row.entity} data-testid={`row-review-${id}`}><td><strong className="entity-name">{row.entity}</strong></td><td><span className="region-pill">{row.region}</span></td><td>{row.submittedBy}</td><td>{row.submitted}</td><td><span className="cell-subtext">Not analyzed</span></td><td><StatusBadge status={row.status} id={`review-${id}`} /></td><td><button className="button-outline" disabled title="Approval persistence is not implemented" data-testid={`button-approval-${id}`}><Check size={13} /> {row.status === 'Ready for review' ? 'Approve' : 'Open'}</button></td></tr>; })}</tbody></table></div></section>
    <div className="boundary-callout"><ShieldCheck size={17} /><div><strong>Approval actions are disabled</strong><span>Approval persistence and workflow state changes are not implemented. The status labels shown are illustrative.</span></div></div>
  </div>;
}

function SubmissionsPage({ region }: { region: Region | 'All regions' }) {
  const rows = filteredByRegion(submissions, region);
  return <div className="page-stack fade-in">
    <div className="submission-stats">
      <div className="mini-stat"><span>WORKBOOKS RECEIVED</span><strong>{getSubmissionCount(region)}</strong><small>illustrative sample records</small></div>
      <div className="mini-stat"><span>READY FOR REVIEW</span><strong>{rows.filter((r) => r.status === 'Ready for review').length}</strong><small>Sample status</small></div>
      <div className="mini-stat mini-stat-attention"><span>EXCEPTIONS</span><strong>{getExceptionCount(region)}</strong><small>Sample status</small></div>
      <div className="mini-stat"><span>LAST ACTIVITY</span><strong className="activity-date">{FY2026_DEMO_REPORTING_DATE}</strong><small>FY2026 · illustrative reporting date</small></div>
    </div>
    <section className="panel table-panel"><div className="panel-heading"><div><div className="eyebrow">FY2026 · REGIONAL WORKBOOK INTAKE</div><h2>All submissions</h2></div><span className="result-count">{rows.length} sample records</span></div><SubmissionTable rows={rows} /></section>
    <div className="sample-notice"><ShieldCheck size={16} /><span>All entity names, people, dates, amounts and statuses shown are illustrative sample data. No database persistence is connected.</span></div>
  </div>;
}

function RegionalPage({ region, comparison, onSelect }: { region: Region | 'All regions'; comparison: VarianceComparison; onSelect: (region: Region | 'All regions') => void }) {
  const summary = getFinancialSummary(comparison);
  const regionalVariances = getRegionalVarianceBreakdown(comparison);
  const visible = regionalVariances
    .filter((item) => region === 'All regions' || item.region === region)
    .map((item) => {
      const exceptions = getExceptionCount(item.region);
      const share = summary.varianceUsd === 0
        ? 0
        : (Math.abs(item.varianceUsd) / Math.abs(summary.varianceUsd)) * 100;
      return {
        ...item,
        submissions: getSubmissionCount(item.region),
        status: exceptions === 0 ? 'On track' : `${exceptions} ${exceptions === 1 ? 'exception' : 'exceptions'}`,
        share: `${share.toFixed(1)}%`,
      };
    });
  return <div className="page-stack fade-in">
    <div className="regional-layout"><RegionChart region={region} comparison={comparison} onSelect={onSelect} />
      <section className="panel regional-total-panel"><div className="eyebrow">CONSOLIDATED · USD</div><div className="regional-total-number mono">{fmtVarianceMillions(summary.varianceUsd)}</div><span className="regional-total-sub">Variance vs {comparison === COMPARISON_OPTIONS[0] ? 'prior month forecast' : 'approved budget'}</span><div className="regional-total-divider" /><div className="regional-kv"><span>Current forecast</span><strong className="mono">{fmtMillions(summary.currentForecastUsd)}</strong></div><div className="regional-kv"><span>Comparison forecast</span><strong className="mono">{fmtMillions(summary.comparisonForecastUsd)}</strong></div><div className="regional-total-foot"><span className="status-dot status-dot-blue" /> FY2026 · illustrative sample data</div></section>
    </div>
    <section className="panel table-panel"><div className="panel-heading"><div><div className="eyebrow">REGIONAL ROLLUP</div><h2>Regional summary</h2></div><span className="unit-label">USD · FY2026</span></div><div className="table-scroll scrollbar-thin"><table className="data-table"><thead><tr><th>REGION</th><th>SUBMISSIONS RECEIVED</th><th>VARIANCE TO BASELINE</th><th>SHARE OF TOTAL</th><th>REVIEW STATUS</th></tr></thead><tbody>{visible.map((item) => <tr key={item.region} data-testid={`row-region-summary-${item.region.toLowerCase()}`}><td><strong className="entity-name">{item.region}</strong></td><td>{item.submissions}</td><td className={`mono ${item.varianceUsd < 0 ? 'negative' : 'positive'}`}>{fmtVarianceUSD(item.varianceUsd)}</td><td><div className="share-cell"><span className="share-track"><i style={{ width: item.share }} /></span>{item.share}</div></td><td><span className={`status-badge ${item.status.includes('exception') ? 'status-exception' : 'status-ready'}`}><i />{item.status}</span></td></tr>)}</tbody></table></div></section>
    <div className="boundary-callout"><AlertCircle size={17} /><div><strong>Regional totals are illustrative</strong><span>Variance and submission totals are derived from the same illustrative source records. No live workbook data is connected.</span></div></div>
  </div>;
}

function ExceptionsPage({ region }: { region: Region | 'All regions' }) {
  const rows = filteredByRegion(submissions.filter((r) => r.status === 'Exception'), region);
  const exceptionDescriptions: Record<string, string> = {
    'United Kingdom Ltd.': 'Illustrative exception status; no calculated financial variance is attached.',
    'Mexico Components S.A.': 'Illustrative exception status; no calculated financial variance is attached.',
  };
  return <div className="page-stack fade-in">
    <div className="exception-banner"><div className="exception-banner-icon"><AlertCircle size={20} /></div><div><strong>{rows.length} items flagged for review</strong><span>Thresholds and records are illustrative sample data. No automated checks are running.</span></div><span className="exception-banner-pill">FY2026</span></div>
    <section className="panel table-panel"><div className="panel-heading"><div><div className="eyebrow">NEEDS ATTENTION</div><h2>Open exceptions</h2></div><span className="sample-chip">Illustrative sample data</span></div>
      {!rows.length ? <EmptyState title="No exceptions in this region" detail="The selected region has no exception records in the current illustrative sample." /> : <div className="exception-cards">{rows.map((row, i) => <article className="exception-card" key={row.entity} data-testid={`card-exception-${i}`}><div className="exception-rank">0{i + 1}</div><div className="exception-main"><div className="exception-title-row"><strong>{row.entity}</strong><span className="region-pill">{row.region}</span></div><p>{exceptionDescriptions[row.entity] ?? 'Illustrative exception status; no calculated financial variance is attached.'}</p><div className="exception-meta">Submitted by {row.submittedBy} <span>·</span> {row.submitted}</div></div><div className="exception-impact"><span>STATUS</span><strong className="mono">Open</strong></div><button className="button-outline" disabled title="Exception management is not persisted" data-testid={`button-exception-review-${i}`}>Review <ArrowRight size={14} /></button></article>)}</div>}
    </section>
    <div className="boundary-callout"><ShieldCheck size={17} /><div><strong>Exception workflow is not connected</strong><span>Review decisions, comments and exception resolution cannot be saved in this demonstration.</span></div></div>
  </div>;
}

function AuditPage() {
  return <div className="page-stack fade-in">
    <div className="audit-header panel"><div className="audit-icon"><FileClock size={19} /></div><div><div className="eyebrow">ACTIVITY LOG · FY2026</div><h2>Workspace history</h2><p>Illustrative activity trail. Events are not sourced from a live audit database.</p></div><div className="audit-readonly"><LockKeyhole size={14} /> READ ONLY</div></div>
    <section className="panel audit-panel"><div className="audit-timeline">{auditRows.map((entry, i) => <div className="audit-entry" key={`${entry.time}-${i}`} data-testid={`row-audit-${i}`}><div className={`audit-entry-mark ${i === 0 ? 'current' : ''}`}>{i === 0 ? <Upload size={14} /> : i === 1 ? <AlertCircle size={14} /> : i === 2 ? <FileSpreadsheet size={14} /> : i === 3 ? <ClipboardCheck size={14} /> : <Clock3 size={14} />}</div><div className="audit-entry-body"><div className="audit-entry-heading"><strong>{entry.action}</strong><span className="audit-time mono">{entry.time}</span></div><span className="audit-target">{entry.target}</span><span className="audit-actor">by {entry.actor}</span></div></div>)}</div></section>
    <div className="sample-notice"><ShieldCheck size={16} /><span>Audit history is sample-only. It does not reflect actual user actions and is not stored in a database.</span></div>
  </div>;
}

function AppRoutes() {
  const [location] = useLocation();
  return (
    <ErrorBoundary resetKey={location}>
      <Switch>
        <Route path="/" component={RoleSelection} />
        <Route path="/analyst/overview"><Workspace page="overview" role="analyst" /></Route>
        <Route path="/analyst/upload"><Workspace page="upload" role="analyst" /></Route>
        <Route path="/analyst/analysis"><Workspace page="analysis" role="analyst" /></Route>
        <Route path="/analyst/approvals"><Workspace page="approvals" role="analyst" /></Route>
        <Route path="/admin/overview"><Workspace page="overview" role="admin" /></Route>
        <Route path="/admin/submissions"><Workspace page="submissions" role="admin" /></Route>
        <Route path="/admin/regional"><Workspace page="regional" role="admin" /></Route>
        <Route path="/admin/exceptions"><Workspace page="exceptions" role="admin" /></Route>
        <Route path="/admin/audit"><Workspace page="audit" role="admin" /></Route>
        <Route component={NotFound} />
      </Switch>
    </ErrorBoundary>
  );
}

const queryClient = new QueryClient();
function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <AppRoutes />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
