import { createContext, useContext, useEffect, useReducer, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  useGetLatestVarianceWorkbookSubmission,
  useAnalyzeVarianceWorkbook,
  type VarianceWorkbookAnalysisResponse,
  type VarianceWorkbookUploadError,
  type WorkbookPersistenceError,
} from '@workspace/api-client-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import NotFound from '@/pages/not-found';
import {
  Activity, AlertCircle, ArrowDownRight, ArrowRight, ArrowUpRight, Bell,
  BookOpenCheck, Boxes, BriefcaseBusiness, Check, ChevronDown, ChevronRight,
  CircleHelp, ClipboardCheck, Clock3, FileClock, FileSpreadsheet, Filter,
  LayoutDashboard, LockKeyhole, Menu, Search, ShieldCheck, Upload, Users,
  X,
} from 'lucide-react';
import { Link, Route, Switch, useLocation, Router as WouterRouter } from 'wouter';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { RegionChart, TrendChart, UploadedTrendChart, VarianceBridge } from '@/components/VarianceCharts';
import { VarianceCommentaryPanel } from '@/components/VarianceCommentaryPanel';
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
import {
  getUploadedOverviewModel,
} from '@/data/workbookOverview';
import {
  getOverviewComparison,
  getOverviewDataSource,
  getWorkspaceSessionGate,
  isOverviewComparisonDisabled,
  initialWorkbookSessionState,
  workbookSessionReducer,
  type WorkbookSessionState,
} from '@/data/workbookSession';

type Role = 'analyst' | 'admin';
type PageKey = 'overview' | 'upload' | 'analysis' | 'approvals' | 'submissions' | 'regional' | 'exceptions' | 'audit';
type WorkbookSessionContextValue = {
  session: WorkbookSessionState;
  uploadedResult: VarianceWorkbookAnalysisResponse | null;
  setUploadedResult: (result: VarianceWorkbookAnalysisResponse) => void;
  markPersistenceUnavailable: () => void;
  retryLatestSubmission: () => void;
};
const WorkbookSessionContext = createContext<WorkbookSessionContextValue | null>(null);
function useWorkbookSession() {
  const session = useContext(WorkbookSessionContext);
  if (!session) throw new Error('Workbook session context is unavailable.');
  return session;
}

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
const fmtExactUSD = (amount: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
const filteredByRegion = <T extends { region: Region }>(rows: T[], region: Region | 'All regions') => region === 'All regions' ? rows : rows.filter((row) => row.region === region);

function getApiErrorMessage(error: unknown): string | undefined {
  if (!error || typeof error !== 'object' || !('data' in error)) return undefined;
  const data = error.data;
  return data &&
    typeof data === 'object' &&
    'error' in data &&
    typeof data.error === 'string'
    ? data.error
    : undefined;
}

const uploadFormSchema = z.object({
  workbook: z.instanceof(File, { message: 'Choose an .xlsx workbook to continue.' })
    .refine((file) => file.name.toLowerCase().endsWith('.xlsx'), 'Select an .xlsx workbook.')
    .refine((file) => file.size <= 10 * 1024 * 1024, 'The workbook must be 10 MB or smaller.'),
  comparison: z.enum(COMPARISON_OPTIONS),
});
type UploadFormValues = z.infer<typeof uploadFormSchema>;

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
          <div className="role-disclaimer"><LockKeyhole size={14} /> Sample data appears only when no saved workbook exists</div>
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
  const {
    session,
    uploadedResult,
    setUploadedResult,
    markPersistenceUnavailable,
    retryLatestSubmission,
  } = useWorkbookSession();
  const [region, setRegion] = useState<Region | 'All regions'>('All regions');
  const initialComparison = uploadedResult
    ? uploadedResult.comparison
    : COMPARISON_OPTIONS[0];
  const [comparison, setComparison] = useState<VarianceComparison>(initialComparison);
  const [mobileNav, setMobileNav] = useState(false);
  const [activeKpi, setActiveKpi] = useState<string | null>(null);
  const [noticePanel, setNoticePanel] = useState<'help' | 'notifications' | null>(null);
  const [, setLocation] = useLocation();
  useEffect(() => {
    if (uploadedResult) setComparison(uploadedResult.comparison);
  }, [uploadedResult]);
  const sessionGate = getWorkspaceSessionGate(
    session.status,
    Boolean(uploadedResult),
    page === 'upload',
  );
  if (sessionGate === 'loading') {
    return <main className="role-screen" role="status"><div className="role-pick"><span className="eyebrow">FY2026 SAVED RESULTS</span><h2>Loading saved workbook…</h2></div></main>;
  }
  if (sessionGate === 'unavailable') {
    return <main className="role-screen"><section className="role-pick" role="alert" data-testid="persistence-unavailable">
      <span className="eyebrow">SAVED WORKBOOK UNAVAILABLE</span>
      <h2>Saved results could not be loaded</h2>
       <p>{session.errorMessage ?? 'Persistent storage is unavailable. Sample figures are hidden until the saved workbook state can be confirmed.'}</p>
      <div className="uploaded-overview-actions">
         <Link href="/analyst/upload" className="button-primary" data-testid="button-reanalyze-saved-workbook">Upload workbook to refresh saved results</Link>
        <button className="button-primary" onClick={retryLatestSubmission} data-testid="button-retry-saved-results">Retry</button>
        <button className="button-outline" onClick={() => setLocation('/')} data-testid="button-back-to-workspace-selection">Workspace selection</button>
      </div>
    </section></main>;
  }
  const uploadedOverview = page === 'overview' &&
    getOverviewDataSource(session) === 'uploaded';
  const displayedComparison = uploadedOverview
    ? getOverviewComparison(session, comparison)
    : comparison;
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
          <div className="topbar-actions"><span className="demo-label"><span className="demo-dot" />{page === 'upload' ? 'Saved workbook intake' : uploadedOverview ? 'Uploaded workbook results' : 'Sample workspace'}</span><button className="icon-button" aria-label="Help" onClick={() => setNoticePanel(noticePanel === 'help' ? 'help' : null)} data-testid="button-help"><CircleHelp size={18} /></button><button className="icon-button notification-button" aria-label="Notifications" onClick={() => setNoticePanel(noticePanel === 'notifications' ? 'notifications' : null)} data-testid="button-notifications"><Bell size={18} /><i /></button><div className="topbar-avatar">{role === 'analyst' ? 'MC' : 'JR'}</div></div>
        </header>
          {noticePanel && <div className="notice-popover" data-testid={`panel-${noticePanel}`}><button className="notice-close" onClick={() => setNoticePanel(null)} aria-label="Close panel" data-testid="button-close-notice"><X size={14} /></button><div className="eyebrow">{noticePanel === 'help' ? 'WORKSPACE GUIDE' : 'ACTIVITY'}</div><strong>{noticePanel === 'help' ? 'VarianceIQ workspace' : 'You’re up to date'}</strong><span>{noticePanel === 'help' ? 'Uploaded workbook analyses are saved as sanitized aggregates and shared across role workspaces. Optional AI commentary and approval actions remain separate.' : 'There are no live notifications in this sample-only workspace.'}</span></div>}
        <div className="content-area">
          <div className="page-heading">
            <div><div className="heading-kicker">{role === 'analyst' ? 'ANALYST WORKSPACE' : 'CONSOLIDATION DESK'} <span>·</span> FY2026</div><h1>{title}</h1><p>{pageDescription(page, role)}</p></div>
            <div className="page-heading-meta"><span className="updated-label"><Clock3 size={13} /> Updated {uploadedOverview && uploadedResult ? new Date(uploadedResult.updatedAt).toLocaleDateString('en-US') : FY2026_DEMO_REPORTING_DATE}</span><span className="illustrative-tag">{page === 'upload' ? 'UPLOAD WORKBENCH · SAVED RESULTS' : uploadedOverview ? 'UPLOADED WORKBOOK · SAVED' : 'ILLUSTRATIVE SAMPLE DATA'}</span></div>
          </div>
          <div className="global-filters">
            <div className="filter-group"><label htmlFor="region-filter"><Filter size={14} /> REGION</label><select id="region-filter" value={region} onChange={(event) => setRegion(event.target.value as Region | 'All regions')} data-testid="select-region-filter"><option>All regions</option><option>Americas</option><option>EMEA</option><option>APAC</option></select></div>
            <div className="filter-separator" />
            <div className="filter-group comparison-filter"><label htmlFor="comparison-filter">COMPARE</label><select id="comparison-filter" value={displayedComparison} disabled={isOverviewComparisonDisabled(session)} onChange={(event) => setComparison(event.target.value as VarianceComparison)} data-testid="select-comparison" aria-label="Compare uploaded FY2026 results"><option>{COMPARISON_OPTIONS[0]}</option><option>{COMPARISON_OPTIONS[1]}</option></select></div>
            <div className="filter-context"><span className="filter-context-dot" /> Currency <strong>USD</strong><span className="filter-context-divider" /> Period <strong>FY2026</strong></div>
          </div>
          <PageContent page={page} role={role} region={region} comparison={displayedComparison} activeKpi={activeKpi} setActiveKpi={setActiveKpi} setRegion={setRegion} setComparison={setComparison} uploadedResult={uploadedResult} setUploadedResult={setUploadedResult} markPersistenceUnavailable={markPersistenceUnavailable} sessionStatus={session.status} sessionErrorMessage={session.errorMessage} />
          <footer className="workspace-footer"><span>VarianceIQ <i>·</i> FY2026 depreciation analysis</span><span>{uploadedOverview ? 'Saved workbook result · pending / unreviewed' : 'Illustrative sample data only'} <i>·</i> USD</span></footer>
        </div>
      </main>
    </div>
  );
}

function pageDescription(page: PageKey, role: Role) {
  const descriptions: Record<PageKey, string> = {
    overview: role === 'analyst' ? 'A clear view of your forecast, movement and review queue.' : 'Regional coverage, submission health and the exceptions that need attention.',
    upload: 'Validate and analyze the supported FY2026 workbook, then save its sanitized result.',
    analysis: 'Trace forecast movement against your selected comparison baseline.',
    approvals: 'Review status and outstanding actions for submitted workbooks.',
    submissions: 'Track incoming regional workbooks and their current status.',
    regional: 'Compare variance exposure across the Americas, EMEA and APAC.',
    exceptions: 'Investigate the items outside expected review thresholds.',
    audit: 'A chronological record of activity in this illustrative workspace.',
  };
  return descriptions[page];
}

function PageContent({ page, role, region, comparison, activeKpi, setActiveKpi, setRegion, setComparison, uploadedResult, setUploadedResult, markPersistenceUnavailable, sessionStatus, sessionErrorMessage }: {
  page: PageKey; role: Role; region: Region | 'All regions'; comparison: VarianceComparison;
  activeKpi: string | null; setActiveKpi: (key: string | null) => void;
  setRegion: (region: Region | 'All regions') => void;
  setComparison: (comparison: VarianceComparison) => void;
  uploadedResult: VarianceWorkbookAnalysisResponse | null;
  setUploadedResult: (result: VarianceWorkbookAnalysisResponse) => void;
  markPersistenceUnavailable: () => void;
  sessionStatus: WorkbookSessionState["status"];
  sessionErrorMessage: string | null;
}) {
  if (page === 'upload') return <UploadPage comparison={comparison} setComparison={setComparison} result={uploadedResult} setUploadedResult={setUploadedResult} markPersistenceUnavailable={markPersistenceUnavailable} sessionStatus={sessionStatus} sessionErrorMessage={sessionErrorMessage} />;
  if (page === 'approvals') return <ApprovalsPage region={region} />;
  if (page === 'submissions') return <SubmissionsPage region={region} savedSubmission={uploadedResult} />;
  if (page === 'regional') return <RegionalPage region={region} comparison={comparison} onSelect={setRegion} />;
  if (page === 'exceptions') return <ExceptionsPage region={region} />;
  if (page === 'audit') return <AuditPage />;
  if (page === 'analysis') return <AnalysisPage region={region} comparison={comparison} onSelect={setRegion} />;
  return <OverviewPage role={role} region={region} comparison={comparison} activeKpi={activeKpi} setActiveKpi={setActiveKpi} onRegionSelect={setRegion} uploadedResult={uploadedResult} />;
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

function OverviewPage({ role, region, comparison, activeKpi, setActiveKpi, onRegionSelect, uploadedResult }: {
  role: Role;
  region: Region | 'All regions';
  comparison: VarianceComparison;
  activeKpi: string | null;
  setActiveKpi: (key: string | null) => void;
  onRegionSelect: (region: Region | 'All regions') => void;
  uploadedResult: VarianceWorkbookAnalysisResponse | null;
}) {
  if (uploadedResult) {
    return <UploadedWorkbookOverview
      role={role}
      region={region}
      comparison={comparison}
      result={uploadedResult}
      activeKpi={activeKpi}
      setActiveKpi={setActiveKpi}
    />;
  }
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

function UploadedWorkbookOverview({
  role,
  region,
  comparison,
  result,
  activeKpi,
  setActiveKpi,
}: {
  role: Role;
  region: Region | 'All regions';
  comparison: VarianceComparison;
  result: VarianceWorkbookAnalysisResponse;
  activeKpi: string | null;
  setActiveKpi: (key: string | null) => void;
}) {
  const {
    analysis,
    monthlyTrend: trendSeries,
    categoryRows,
  } = getUploadedOverviewModel(result, comparison, region);
  const roleLabel = role === 'analyst' ? 'Analyst' : 'Admin';
  const summary = region === 'All regions'
    ? analysis.total
    : analysis.byRegion.find((item) => item.region === region) ?? null;
  const visibleRegions = analysis.byRegion.filter(
    (item) => region === 'All regions' || item.region === region,
  );
  const visibleBuildings = analysis.byBuilding.filter(
    (item) => region === 'All regions' || item.region === region,
  );
  const materialityLabel = summary
    ? summary.materiality.flagged ? 'Flagged' : 'Not flagged'
    : 'Unavailable';
  const cards = [
    {
      id: 'forecast',
      label: 'Current forecast',
      value: summary ? fmtExactUSD(summary.currentFy2026Usd) : '—',
      detail: `${region} · FY2026 · USD`,
    },
    {
      id: 'comparison',
      label: 'Selected comparison',
      value: summary ? fmtExactUSD(summary.comparisonFy2026Usd) : '—',
      detail: result.comparison,
    },
    {
      id: 'variance',
      label: 'Variance to baseline',
      value: summary ? fmtVarianceUSD(summary.varianceUsd) : '—',
      detail: `${summary?.classification ?? 'No regional data'} · ${materialityLabel.toLowerCase()}`,
    },
    {
      id: 'records',
      label: 'Validated records',
      value: `${result.validation.analysisRecords}`,
      detail: 'Across the saved workbook',
    },
  ];
  const visibleTitle = activeKpi
    ? cards.find((card) => card.id === activeKpi)?.label
    : null;

  return <div className="page-stack fade-in" data-testid="uploaded-workbook-overview">
    <section className="uploaded-overview-banner" data-testid="uploaded-overview-banner">
      <div>
        <div className="eyebrow">UPLOADED WORKBOOK RESULTS · SAVED</div>
        <strong>{roleLabel} Overview is using the latest saved workbook</strong>
        <span>{result.filename} · Viewing {comparison} · Saved {new Date(result.createdAt).toLocaleString('en-US')} · Pending / unreviewed</span>
      </div>
      <div className="uploaded-overview-actions">
          <Link href={role === 'admin' ? '/admin/submissions' : '/analyst/upload'} className="button-outline" data-testid="link-analyze-another-comparison">{role === 'admin' ? 'View saved submission' : 'Workbook details'}</Link>
      </div>
    </section>

    <div className="kpi-grid">{cards.map((card) => <KpiCard
      key={card.id}
      {...card}
      active={activeKpi === card.id}
      onClick={() => setActiveKpi(activeKpi === card.id ? null : card.id)}
    />)}</div>
    {visibleTitle && <div className="active-kpi-context" data-testid="status-kpi-filter"><span><Search size={14} /> View focus: <strong>{visibleTitle}</strong></span><button onClick={() => setActiveKpi(null)} data-testid="button-clear-kpi-filter">Clear focus <X size={13} /></button></div>}

    <div className="dashboard-grid uploaded-overview-grid">
      <UploadedTrendChart
        region={region}
        comparison={comparison}
        series={trendSeries}
      />
      <section className="panel table-panel uploaded-summary-panel">
        <div className="panel-heading"><div><div className="eyebrow">UPLOADED WORKBOOK · {result.fiscalYear}</div><h2>Variance by region</h2></div><span className="unit-label">{result.comparison}</span></div>
        <div className="table-scroll scrollbar-thin"><table className="data-table uploaded-overview-table">
          <thead><tr><th>REGION</th><th>CURRENT</th><th>COMPARISON</th><th>VARIANCE</th></tr></thead>
          <tbody>{visibleRegions.length ? visibleRegions.map((item) => <tr key={item.region}>
            <td><span className="region-pill">{item.region}</span></td>
            <td className="mono">{fmtExactUSD(item.currentFy2026Usd)}</td>
            <td className="mono">{fmtExactUSD(item.comparisonFy2026Usd)}</td>
            <td className={`mono ${item.varianceUsd < 0 ? 'negative' : 'positive'}`}>{fmtVarianceUSD(item.varianceUsd)}</td>
          </tr>) : <tr><td colSpan={4}>No uploaded records for {region}.</td></tr>}</tbody>
        </table></div>
      </section>
    </div>

    <section className="panel table-panel" data-testid="panel-uploaded-categories">
      <div className="panel-heading"><div><div className="eyebrow">UPLOADED WORKBOOK · ANALYST CLASSIFICATIONS</div><h2>Variance by analyst category</h2></div><span className="unit-label">{comparison}</span></div>
      <div className="table-scroll scrollbar-thin"><table className="data-table uploaded-overview-table" data-testid="table-uploaded-categories">
        <thead><tr><th>ANALYST CATEGORY</th><th>CURRENT</th><th>COMPARISON</th><th>VARIANCE</th><th>CLASSIFICATION</th><th>MATERIALITY</th></tr></thead>
        <tbody>{categoryRows.length ? categoryRows.map((item) => <tr key={`${'region' in item ? item.region : 'all'}-${item.analystCategory}`}>
          <td><strong className="entity-name">{item.analystCategory}</strong></td>
          <td className="mono">{fmtExactUSD(item.currentFy2026Usd)}</td>
          <td className="mono">{fmtExactUSD(item.comparisonFy2026Usd)}</td>
          <td className={`mono ${item.varianceUsd < 0 ? 'negative' : 'positive'}`}>{fmtVarianceUSD(item.varianceUsd)}</td>
          <td>{item.classification}</td>
          <td>{item.materiality.flagged ? 'Flagged' : 'Not flagged'}</td>
        </tr>) : <tr><td colSpan={6}>No uploaded category records for {region}.</td></tr>}</tbody>
      </table></div>
    </section>

    <section className="panel table-panel">
      <div className="panel-heading"><div><div className="eyebrow">UPLOADED WORKBOOK · BUILDING DETAIL</div><h2>Variance by building</h2></div><span className="unit-label">USD · FY2026</span></div>
      <div className="table-scroll scrollbar-thin"><table className="data-table uploaded-overview-table" data-testid="table-uploaded-buildings">
        <thead><tr><th>REGION</th><th>BUILDING</th><th>CURRENT</th><th>COMPARISON</th><th>VARIANCE</th><th>CLASSIFICATION</th></tr></thead>
        <tbody>{visibleBuildings.length ? visibleBuildings.map((item) => <tr key={`${item.region}-${item.building}`}>
          <td><span className="region-pill">{item.region}</span></td>
          <td><strong className="entity-name">{item.building}</strong></td>
          <td className="mono">{fmtExactUSD(item.currentFy2026Usd)}</td>
          <td className="mono">{fmtExactUSD(item.comparisonFy2026Usd)}</td>
          <td className={`mono ${item.varianceUsd < 0 ? 'negative' : 'positive'}`}>{fmtVarianceUSD(item.varianceUsd)}</td>
          <td>{item.classification}</td>
        </tr>) : <tr><td colSpan={6}>No uploaded records for {region}.</td></tr>}</tbody>
      </table></div>
    </section>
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
    <div className="boundary-callout"><AlertCircle size={17} /><div><strong>This view uses illustrative sample data</strong><span>Upload the supported workbook for deterministic FY2026 calculations. AI narratives, workbook persistence and approval workflows are not connected.</span></div></div>
  </div>;
}

function UploadPage({ comparison, setComparison, result, setUploadedResult, markPersistenceUnavailable, sessionStatus, sessionErrorMessage }: {
  comparison: VarianceComparison;
  setComparison: (comparison: VarianceComparison) => void;
  result: VarianceWorkbookAnalysisResponse | null;
  setUploadedResult: (result: VarianceWorkbookAnalysisResponse) => void;
  markPersistenceUnavailable: () => void;
  sessionStatus: WorkbookSessionState["status"];
  sessionErrorMessage: string | null;
}) {
  const form = useForm<UploadFormValues>({
    resolver: zodResolver(uploadFormSchema),
    defaultValues: { comparison },
  });
  const selectedFile = form.watch('workbook');
  const [serverIssues, setServerIssues] = useState<NonNullable<VarianceWorkbookUploadError['issues']>>([]);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStage, setUploadStage] = useState<'uploading' | 'processing' | 'complete' | null>(null);
  const uploadMutation = useAnalyzeVarianceWorkbook({
    request: {
      onUploadProgress: ({ loaded, total }) => {
        if (total > 0) {
          setUploadProgress(Math.min(100, Math.round((loaded / total) * 100)));
          setUploadStage(loaded >= total ? 'processing' : 'uploading');
        }
      },
    },
  });

  useEffect(() => {
    form.setValue('comparison', comparison);
  }, [comparison, form.setValue]);

  const onSubmit = (values: UploadFormValues) => {
    setServerIssues([]);
    setRequestError(null);
    setUploadProgress(0);
    setUploadStage('uploading');
    uploadMutation.mutate(
      { data: { file: values.workbook, comparison: values.comparison } },
      {
        onSuccess: (response) => {
          setUploadedResult(response);
          setUploadProgress(100);
          setUploadStage('complete');
        },
        onError: (error) => {
          const uploadError = error as Error & {
            data?: (VarianceWorkbookUploadError | WorkbookPersistenceError) | null;
          };
          const persistenceError =
            uploadError.data && 'code' in uploadError.data &&
            uploadError.data.code === 'WORKBOOK_PERSISTENCE_UNAVAILABLE';
          if (persistenceError) markPersistenceUnavailable();
          setServerIssues(uploadError.data && 'issues' in uploadError.data ? uploadError.data.issues ?? [] : []);
          setRequestError(
            uploadError.data?.error ?? 'The workbook could not be analyzed. Check the file and try again.',
          );
          setUploadStage(null);
        },
      },
    );
  };

  return <div className="page-stack fade-in">
     <div className="upload-layout">
      <section className="panel upload-panel">
        <div className="panel-heading"><div><div className="eyebrow">FY2026 WORKBOOK INTAKE</div><h2>Analyze a supported workbook</h2></div><span className="step-counter">XLSX <span>/ 10 MB MAX</span></span></div>
        <Form {...form}>
          <form className="workbook-upload-form" onSubmit={form.handleSubmit(onSubmit)} noValidate>
            <FormField control={form.control} name="workbook" render={({ field }) => (
              <FormItem className="workbook-file-field">
                <FormLabel>VarianceIQ FY2026 v3 workbook</FormLabel>
                <FormControl>
                  <input
                    ref={field.ref}
                    name={field.name}
                    type="file"
                    accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    onBlur={field.onBlur}
                    onChange={(event) => {
                      field.onChange(event.target.files?.[0]);
                      setServerIssues([]);
                      setRequestError(null);
                    }}
                    data-testid="input-workbook-file"
                  />
                </FormControl>
                <span className="upload-file-help">{selectedFile ? `${selectedFile.name} · ${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB` : 'Choose the supplied v3 workbook format. Excel files are validated on the server.'}</span>
                <FormMessage />
              </FormItem>
            )} />
            <FormField control={form.control} name="comparison" render={({ field }) => (
              <FormItem className="workbook-comparison-field">
                <FormLabel>Comparison</FormLabel>
                <FormControl>
                  <select
                    {...field}
                    value={comparison}
                    onChange={(event) => {
                      const nextComparison = event.target.value as VarianceComparison;
                      field.onChange(nextComparison);
                      setComparison(nextComparison);
                    }}
                    data-testid="select-upload-comparison"
                  >
                    {COMPARISON_OPTIONS.map((option) => <option key={option}>{option}</option>)}
                  </select>
                </FormControl>
                <FormMessage />
              </FormItem>
            )} />
            <div className="upload-submit-row">
              <button
                className="button-primary"
                type="submit"
                disabled={uploadMutation.isPending}
                data-testid="button-upload-workbook"
              >
                {uploadMutation.isPending ? <><span className="upload-spinner" /> Validating workbook…</> : <><Upload size={15} /> Upload and analyze</>}
              </button>
              <span>Selected comparison: <strong>{comparison}</strong></span>
            </div>
          </form>
        </Form>
        {uploadMutation.isPending && (
          <div className="upload-progress" role="status" aria-live="polite" data-testid="upload-progress">
            <div className="upload-progress-heading"><strong>{uploadStage === 'processing' ? 'Upload complete · validating and calculating on the server' : 'Uploading workbook'}</strong><span>{uploadProgress}%</span></div>
            <div className="upload-progress-track"><span style={{ width: `${uploadProgress}%` }} /></div>
          </div>
        )}
        {requestError && <div className="upload-error" role="alert" data-testid="upload-error"><AlertCircle size={16} /><div><strong>{requestError}</strong><ul>{serverIssues.slice(0, 8).map((issue, index) => <li key={`${issue.sheet}-${issue.row}-${issue.column}-${issue.code}-${index}`}><span>{issue.sheet}{issue.row ? ` · row ${issue.row}` : ''}{issue.column ? ` · ${issue.column}` : ''}</span>{issue.message}</li>)}</ul>{serverIssues.length > 8 && <small>Showing 8 of {serverIssues.length} issues.</small>}</div></div>}
        <div className="intake-fields workbook-intake-meta">
          <div className="field-label">REPORTING PERIOD <span>From workbook</span></div><div className="field-display"><Clock3 size={15} /> FY2026 · USD</div>
          <div className="field-label">ANALYSIS SCOPE <span>Full workbook</span></div><div className="field-display"><span className="field-region-dot" /> Americas · EMEA · APAC</div>
        </div>
      </section>
    <aside className="panel upload-guidance"><div className="guidance-mark"><BookOpenCheck size={18} /></div><div className="eyebrow">SUPPORTED TEMPLATE</div><h2>Before you begin</h2><ul><li><span>01</span><p>Use the VarianceIQ FY2026 synthetic v3 workbook with its required sheets and headers.</p></li><li><span>02</span><p>Jan–Oct values are actuals; Nov–Dec values are forecast. Blank months and unavailable formula results are rejected.</p></li><li><span>03</span><p>Analyst categories come from Project_Changes. Both comparison baselines and the 12 monthly points are saved; the selection sets the initial Overview view.</p></li></ul><div className="guidance-foot"><LockKeyhole size={14} /> Sanitized aggregates are saved; the workbook file is not retained.</div></aside>
    </div>
      {sessionStatus === 'unavailable' && !result
        ? <div className="boundary-callout" role="status" data-testid="legacy-reanalysis-notice"><AlertCircle size={17} /><div><strong>Saved workbook needs attention</strong><span>{sessionErrorMessage ?? 'The saved workbook result could not be loaded.'} Uploading a current workbook will add a new saved analysis without deleting the older record.</span></div></div>
        : result
          ? <UploadedWorkbookResult result={result} />
          : sessionStatus === 'ready'
            ? <div className="sample-notice"><ShieldCheck size={16} /><span>No saved workbook submission is available yet. Analysis will be saved to the workspace database when upload succeeds.</span></div>
            : null}
    <section className="panel table-panel"><div className="panel-heading"><div><div className="eyebrow">ILLUSTRATIVE SAMPLE ACTIVITY</div><h2>Latest sample submissions</h2></div><span className="sample-chip">Not uploaded results</span></div><SubmissionTable rows={submissions.slice(0, 3)} compact /></section>
  </div>;
}

function UploadedWorkbookResult({ result }: { result: VarianceWorkbookAnalysisResponse }) {
  const total = result.analysis.total;
  const reconciliation = result.reconciliation;
  const qaWarnings = reconciliation.qaChecks.filter(
    (check) => check.computedStatus === 'WARNING' && check.reportedStatus.toUpperCase() === 'PASS',
  );
  const qaFailures = reconciliation.qaChecks.filter(
    (check) => check.computedStatus === 'FAIL' || check.reportedStatus.toUpperCase() !== 'PASS',
  );
  const scenarioWarnings = reconciliation.scenarioChecks.filter(
    (check) => check.computedStatus === 'WARNING' || check.computedStatus === 'UNVERIFIED',
  );
  const scenarioFailures = reconciliation.scenarioChecks.filter(
    (check) => check.computedStatus === 'FAIL' || check.reportedStatus.toUpperCase() !== 'PASS',
  );
  const farFailures = reconciliation.farChecks.filter((check) => check.computedStatus !== 'PASS' || check.reportedStatus.toUpperCase() !== 'PASS');
  const farPasses = reconciliation.farChecks.length - farFailures.length;
  const failedBuildings = reconciliation.byBuilding.filter((building) => building.status !== 'PASS');
  const aggregateDollarPasses = Object.values(reconciliation.differences).filter(
    (difference) => Math.abs(difference) <= 0.01,
  ).length;
  const allWarnings = [...qaWarnings, ...scenarioWarnings];
  const warningCount = allWarnings.length;
  const hardFailures = [
    ...(reconciliation.dollarControlStatus === 'FAIL'
      ? ['Source schedule totals do not match Control_Summary dollar controls.']
      : []),
    ...failedBuildings.map((building) => `${building.region} · ${building.building}: one or more dollar control differences exceed $0.01.`),
    ...qaFailures.map((check) => `${check.check}: ${check.detail}`),
    ...scenarioFailures.map((check) => `${check.check}: ${check.detail}`),
    ...farFailures.map((check) => `FAR ${check.projectId}: ${check.detail}`),
  ];
  const reconciliationTone = reconciliation.status === 'FAIL'
    ? 'reconciliation-fail'
    : reconciliation.status === 'WARNING'
      ? 'reconciliation-warning'
      : 'reconciliation-pass';
  const reconciliationLabel = reconciliation.status === 'FAIL'
    ? 'Hard reconciliation failure'
    : reconciliation.status === 'WARNING'
      ? 'Dollar controls passed with workbook warnings'
      : 'Workbook controls passed';
  const absoluteMateriality = total.materiality.absoluteFlag ? 'flagged' : 'not flagged';
  const relativeMateriality = total.materiality.relativeFlag === null
    ? 'not defined for zero comparison'
    : total.materiality.relativeFlag ? 'flagged' : 'not flagged';
  const formatComparison = (amount: number) => fmtExactUSD(amount);

  return <section className="uploaded-result page-stack" aria-label="Uploaded workbook analysis results" data-testid="uploaded-workbook-result">
    <div className="uploaded-result-heading">
      <div><div className="eyebrow">SAVED WORKBOOK · DETERMINISTIC RESULT</div><h2>Deterministic FY2026 analysis</h2><p>{result.filename} · {result.comparison} · {result.currency} · {result.fiscalYear}</p></div>
      <span className="sample-chip">Pending / unreviewed</span>
    </div>
    <div className="upload-result-kpis">
      <div className="upload-result-kpi"><span>Current FY2026</span><strong className="mono">{fmtExactUSD(total.currentFy2026Usd)}</strong><small>Jan–Oct actuals + Nov–Dec forecast</small></div>
      <div className="upload-result-kpi"><span>Selected comparison</span><strong className="mono">{fmtExactUSD(total.comparisonFy2026Usd)}</strong><small>{result.comparison}</small></div>
      <div className="upload-result-kpi"><span>Variance</span><strong className={`mono ${total.varianceUsd < 0 ? 'negative' : 'positive'}`}>{fmtVarianceUSD(total.varianceUsd)}</strong><small>{total.classification} · expense convention</small></div>
      <div className="upload-result-kpi"><span>Materiality</span><strong className={total.materiality.flagged ? 'materiality-hit' : ''}>{total.materiality.flagged ? 'Flagged' : 'Not flagged'}</strong><small>Absolute ${total.materiality.absoluteThresholdUsd.toLocaleString()}: {absoluteMateriality} · Relative {total.materiality.relativeThresholdPercent}%: {relativeMateriality}</small></div>
    </div>
    <div className={`upload-reconciliation-banner ${reconciliationTone}`} role={reconciliation.status === 'FAIL' ? 'alert' : 'status'} data-testid="upload-reconciliation-status">
      <div><strong>{reconciliationLabel}</strong><span>{reconciliation.status === 'FAIL' ? `${hardFailures.length} hard check${hardFailures.length === 1 ? '' : 's'} require attention. Dollar control, QA note, scenario and FAR outcomes are listed separately below.` : reconciliation.status === 'WARNING' ? 'Deterministic dollar controls and FAR checks are shown separately from workbook note warnings and unverified percentage fields.' : 'All deterministic dollar controls and workbook checks passed.'}</span></div>
      <span className="status-badge"><i />Dollar controls {reconciliation.dollarControlStatus} · {reconciliation.byBuilding.filter((building) => building.status === 'PASS').length}/{reconciliation.byBuilding.length} buildings</span>
    </div>
    <div className="upload-status-summary" aria-label="Workbook status summary" data-testid="upload-status-summary">
      <div className={`upload-status-card ${reconciliation.dollarControlStatus === 'PASS' ? 'status-card-pass' : 'status-card-fail'}`}><span>{reconciliation.dollarControlStatus} · {aggregateDollarPasses}/5 aggregate</span><strong>Dollar controls · {reconciliation.byBuilding.length - failedBuildings.length}/{reconciliation.byBuilding.length} buildings</strong><small>All five dollar totals and variances are checked independently from workbook note text.</small></div>
      <div className={`upload-status-card ${reconciliation.farStatus === 'PASS' ? 'status-card-pass' : 'status-card-fail'}`}><span>{reconciliation.farStatus} · {farPasses}/{reconciliation.farChecks.length}</span><strong>FAR reconciliations</strong><small>Capitalized capex, useful lives, and November–December depreciation checks.</small></div>
      <div className="upload-status-card status-card-warning"><span>WARNING · {warningCount}</span><strong>{qaWarnings.length} QA note warning{qaWarnings.length === 1 ? '' : 's'}{scenarioWarnings.length ? ` · ${scenarioWarnings.length} scenario warning${scenarioWarnings.length === 1 ? '' : 's'}` : ''}</strong><small>Literal QA note text is not treated as a deterministic dollar control.</small></div>
      <div className="upload-status-card status-card-unverified"><span>{reconciliation.percentageStatus} · 2 fields</span><strong>Control_Summary columns I and K</strong><small>{reconciliation.percentageDetail}</small></div>
      {hardFailures.length > 0 && <div className="upload-status-card status-card-fail"><span>FAIL · {hardFailures.length}</span><strong>Hard control or workbook check failures</strong><small>Review the listed failures and dollar differences.</small></div>}
    </div>
    {allWarnings.length > 0 && <section className="upload-status-detail upload-warning-detail" data-testid="upload-qa-note-warnings">
      <h3>Workbook warnings · {warningCount}</h3>
      <ul>{allWarnings.map((check) => <li key={check.check}><strong>{check.check}</strong><span>{check.detail}</span></li>)}</ul>
    </section>}
    {hardFailures.length > 0 && <section className="upload-status-detail upload-hard-failure-detail" role="alert" data-testid="upload-hard-failures">
      <h3>Hard failures · {hardFailures.length}</h3>
      <ul>{hardFailures.map((failure) => <li key={failure}>{failure}</li>)}</ul>
    </section>}
    <div className="upload-validation-summary">
      <div><strong>{result.validation.validatedSheetCount} sheets validated</strong><span>{result.validation.sourceRowsCurrent} current · {result.validation.sourceRowsPrior} prior · {result.validation.sourceRowsBudget} budget source rows</span></div>
      <div><strong>{result.validation.analysisRecords} analysis records</strong><span>{result.validation.farAssetsMerged} linked FAR assets merged · {result.validation.unlinkedAs1AssetsClassifiedFar} unlinked AS1 assets classed as FAR from the workbook's source definition</span></div>
      <div className="category-counts"><strong>Analyst category counts</strong><span>{Object.entries(result.validation.categoryCounts).map(([category, count]) => `${category}: ${count}`).join(' · ')}</span></div>
    </div>
    <div className="uploaded-result-grid uploaded-control-grid">
      <section className="panel table-panel">
        <div className="panel-heading"><div><div className="eyebrow">CONSOLIDATED CONTROL TOTALS</div><h2>Source schedules vs Control_Summary</h2></div><span className="unit-label">USD · FY2026</span></div>
        <div className="table-scroll scrollbar-thin"><table className="data-table upload-result-table"><thead><tr><th>CONTROL</th><th>SOURCE SCHEDULES</th><th>CONTROL SUMMARY</th><th>DIFFERENCE</th></tr></thead><tbody>
          {([
            ['Current', reconciliation.sourceTotals.currentFy2026Usd, reconciliation.controlTotals.currentFy2026Usd, reconciliation.differences.currentFy2026Usd],
            ['Prior month', reconciliation.sourceTotals.priorFy2026Usd, reconciliation.controlTotals.priorFy2026Usd, reconciliation.differences.priorFy2026Usd],
            ['Approved budget', reconciliation.sourceTotals.budgetFy2026Usd, reconciliation.controlTotals.budgetFy2026Usd, reconciliation.differences.budgetFy2026Usd],
            ['Current vs prior', reconciliation.sourceTotals.currentVsPriorUsd, reconciliation.controlTotals.currentVsPriorUsd, reconciliation.differences.currentVsPriorUsd],
            ['Current vs budget', reconciliation.sourceTotals.currentVsBudgetUsd, reconciliation.controlTotals.currentVsBudgetUsd, reconciliation.differences.currentVsBudgetUsd],
          ] as const).map(([label, source, control, difference]) => <tr key={label}><td><strong className="entity-name">{label}</strong></td><td className="mono">{formatComparison(source)}</td><td className="mono">{formatComparison(control)}</td><td className={`mono ${Math.abs(difference) <= 0.01 ? 'positive' : 'negative'}`}>{formatComparison(difference)}</td></tr>)}
        </tbody></table></div>
      </section>
    </div>
    <section className="panel table-panel">
      <div className="panel-heading"><div><div className="eyebrow">BUILDING RECONCILIATION</div><h2>Current, comparison and variance by building</h2></div><span className="unit-label">{result.comparison}</span></div>
      <div className="table-scroll scrollbar-thin"><table className="data-table upload-result-table"><thead><tr><th>REGION</th><th>BUILDING</th><th>CURRENT FY2026</th><th>COMPARISON FY2026</th><th>VARIANCE</th><th>CONTROL</th></tr></thead><tbody>
        {result.analysis.byBuilding.map((row) => {
          const control = reconciliation.byBuilding.find((item) => item.region === row.region && item.building === row.building);
          return <tr key={`${row.region}-${row.building}`}><td><span className="region-pill">{row.region}</span></td><td><strong className="entity-name">{row.building}</strong></td><td className="mono">{fmtExactUSD(row.currentFy2026Usd)}</td><td className="mono">{fmtExactUSD(row.comparisonFy2026Usd)}</td><td className={`mono ${row.varianceUsd < 0 ? 'negative' : 'positive'}`}>{fmtVarianceUSD(row.varianceUsd)}</td><td><span className={`status-badge ${control?.status === 'PASS' ? 'status-ready' : 'status-exception'}`}><i />{control?.status ?? 'Unverified'}</span></td></tr>;
        })}
      </tbody></table></div>
    </section>
    <details className="panel upload-control-details">
      <summary>Detailed QA, scenario and FAR checks</summary>
      <div className="upload-check-columns">
        <div><h3>QA checks · {qaWarnings.length} warnings · {qaFailures.length} failures</h3>{reconciliation.qaChecks.map((check) => <div className="upload-check-row" key={check.check}><span className={check.computedStatus === 'PASS' ? 'positive' : check.computedStatus === 'WARNING' || check.computedStatus === 'UNVERIFIED' ? 'status-warning-text' : 'negative'}>{check.computedStatus}</span><div><strong>{check.check}</strong><small>{check.detail}</small></div></div>)}</div>
        <div><h3>Scenarios · {scenarioWarnings.length} warnings · {scenarioFailures.length} failures · FAR {reconciliation.farStatus}</h3>{reconciliation.scenarioChecks.map((check) => <div className="upload-check-row" key={check.check}><span className={check.computedStatus === 'PASS' ? 'positive' : check.computedStatus === 'WARNING' || check.computedStatus === 'UNVERIFIED' ? 'status-warning-text' : 'negative'}>{check.computedStatus}</span><div><strong>{check.check}</strong><small>{check.detail}</small></div></div>)}{reconciliation.farChecks.map((check) => <div className="upload-check-row" key={check.projectId}><span className={check.computedStatus === 'PASS' ? 'positive' : 'negative'}>{check.computedStatus}</span><div><strong>{check.projectId} · {check.assetId}</strong><small>{check.detail} · Capex delta {fmtExactUSD(check.capexDifferenceUsd)}; Nov {fmtExactUSD(check.novemberDifferenceUsd)}; Dec {fmtExactUSD(check.decemberDifferenceUsd)}</small></div></div>)}</div>
      </div>
    </details>
    <div className="boundary-callout"><ShieldCheck size={17} /><div><strong>Deterministic analysis · saved aggregate</strong><span>Sanitized financial aggregates and reconciliation results are saved. The raw workbook is not retained; AI commentary remains a separate draft and approval actions are not implemented.</span></div></div>
    <VarianceCommentaryPanel analysis={result} />
  </section>;
}

function ApprovalsPage({ region }: { region: Region | 'All regions' }) {
  const rows = filteredByRegion(submissions, region);
  return <div className="page-stack fade-in">
    <div className="review-summary panel"><div className="review-summary-copy"><div className="eyebrow">REVIEW QUEUE · FY2026</div><h2>Review status at a glance</h2><p>Sample statuses only. Actions are not saved or persisted.</p></div><div className="review-stat"><strong>{rows.filter((r) => r.status === 'Ready for review').length}</strong><span>Ready for review</span></div><div className="review-stat"><strong>{rows.filter((r) => r.status === 'In review').length}</strong><span>In review</span></div><div className="review-stat"><strong>{rows.filter((r) => r.status === 'Exception').length}</strong><span>Exceptions</span></div></div>
    <section className="panel table-panel"><div className="panel-heading"><div><div className="eyebrow">REGIONAL SUBMISSIONS</div><h2>Review & approvals</h2></div><span className="sample-chip">Illustrative sample data</span></div><div className="table-scroll scrollbar-thin"><table className="data-table"><thead><tr><th>ENTITY</th><th>REGION</th><th>SUBMITTED BY</th><th>RECEIVED</th><th>ANALYSIS</th><th>STATUS</th><th>NEXT ACTION</th></tr></thead><tbody>{rows.map((row) => { const id = row.entity.toLowerCase().replace(/[^a-z0-9]+/g, '-'); return <tr key={row.entity} data-testid={`row-review-${id}`}><td><strong className="entity-name">{row.entity}</strong></td><td><span className="region-pill">{row.region}</span></td><td>{row.submittedBy}</td><td>{row.submitted}</td><td><span className="cell-subtext">Not analyzed</span></td><td><StatusBadge status={row.status} id={`review-${id}`} /></td><td><button className="button-outline" disabled title="Approval persistence is not implemented" data-testid={`button-approval-${id}`}><Check size={13} /> {row.status === 'Ready for review' ? 'Approve' : 'Open'}</button></td></tr>; })}</tbody></table></div></section>
    <div className="boundary-callout"><ShieldCheck size={17} /><div><strong>Approval actions are disabled</strong><span>Approval persistence and workflow state changes are not implemented. The status labels shown are illustrative.</span></div></div>
  </div>;
}

function SubmissionsPage({
  region,
  savedSubmission,
}: {
  region: Region | 'All regions';
  savedSubmission: VarianceWorkbookAnalysisResponse | null;
}) {
  const rows = filteredByRegion(submissions, region);
  const savedSummary = savedSubmission
    ? region === 'All regions'
      ? savedSubmission.analysis.total
      : savedSubmission.analysis.byRegion.find((item) => item.region === region) ?? null
    : null;
  return <div className="page-stack fade-in">
    {savedSubmission && <section className="panel table-panel" data-testid="saved-admin-submission">
      <div className="panel-heading"><div><div className="eyebrow">LATEST SAVED WORKBOOK</div><h2>{savedSubmission.filename}</h2></div><span className="sample-chip">Pending / unreviewed</span></div>
      {savedSummary ? <div className="table-scroll scrollbar-thin"><table className="data-table"><thead><tr><th>COMPARISON</th><th>CURRENT FY2026</th><th>COMPARISON FY2026</th><th>VARIANCE</th><th>RECONCILIATION</th><th>REVIEW</th></tr></thead><tbody><tr>
        <td>{savedSubmission.comparison}</td>
        <td className="mono">{fmtExactUSD(savedSummary.currentFy2026Usd)}</td>
        <td className="mono">{fmtExactUSD(savedSummary.comparisonFy2026Usd)}</td>
        <td className="mono">{fmtVarianceUSD(savedSummary.varianceUsd)}</td>
        <td>{savedSubmission.reconciliation.status}</td>
        <td>Pending / unreviewed</td>
      </tr></tbody></table></div> : <EmptyState title={`No saved workbook totals for ${region}`} detail="The latest saved submission does not include this region." />}
      <div className="sample-notice"><ShieldCheck size={16} /><span>Saved {new Date(savedSubmission.createdAt).toLocaleString('en-US')}. No approval action or review workflow is implemented.</span></div>
    </section>}
    <div className="submission-stats">
      <div className="mini-stat"><span>WORKBOOKS RECEIVED</span><strong>{getSubmissionCount(region)}</strong><small>illustrative sample records</small></div>
      <div className="mini-stat"><span>READY FOR REVIEW</span><strong>{rows.filter((r) => r.status === 'Ready for review').length}</strong><small>Sample status</small></div>
      <div className="mini-stat mini-stat-attention"><span>EXCEPTIONS</span><strong>{getExceptionCount(region)}</strong><small>Sample status</small></div>
      <div className="mini-stat"><span>LAST ACTIVITY</span><strong className="activity-date">{FY2026_DEMO_REPORTING_DATE}</strong><small>FY2026 · illustrative reporting date</small></div>
    </div>
    <section className="panel table-panel"><div className="panel-heading"><div><div className="eyebrow">ILLUSTRATIVE FY2026 ACTIVITY</div><h2>Sample submissions</h2></div><span className="result-count">{rows.length} sample records</span></div><SubmissionTable rows={rows} /></section>
    <div className="sample-notice"><ShieldCheck size={16} /><span>The saved workbook above is a persistent database record. The separate sample submissions below remain illustrative only.</span></div>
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
  const latestSubmissionQuery = useGetLatestVarianceWorkbookSubmission({
    query: { retry: false, refetchOnWindowFocus: false },
  });
  const [session, dispatchWorkbookSession] = useReducer(
    workbookSessionReducer,
    initialWorkbookSessionState,
  );
  useEffect(() => {
    if (latestSubmissionQuery.error) {
      dispatchWorkbookSession({
        type: 'latest-load-failed',
        message: getApiErrorMessage(latestSubmissionQuery.error),
      });
    } else if (latestSubmissionQuery.isSuccess) {
      dispatchWorkbookSession({
        type: 'latest-loaded',
        result: latestSubmissionQuery.data.submission,
      });
    }
  }, [
    latestSubmissionQuery.isSuccess,
    latestSubmissionQuery.isError,
    latestSubmissionQuery.error,
    latestSubmissionQuery.data,
  ]);
  const uploadedResult = session.result;
  const setUploadedResult = (result: VarianceWorkbookAnalysisResponse) =>
    dispatchWorkbookSession({ type: 'analysis-succeeded', result });
  const markPersistenceUnavailable = () =>
    dispatchWorkbookSession({ type: 'persistence-failed' });
  const retryLatestSubmission = () => {
    void latestSubmissionQuery.refetch();
  };
  return (
    <WorkbookSessionContext.Provider value={{
      session,
      uploadedResult,
      setUploadedResult: (result) => setUploadedResult(result),
      markPersistenceUnavailable,
      retryLatestSubmission,
    }}>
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
    </WorkbookSessionContext.Provider>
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
