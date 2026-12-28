import { useMemo } from 'react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import {
  COMPARISON_OPTIONS,
  getFinancialSummary,
  getRegionalVarianceBreakdown,
  priorMonthMovements,
  trendData,
  type Region,
  type VarianceComparison,
} from '@/data/sampleData';
import type { UploadedTrendValue } from '@/data/workbookOverview';

type Props = { region: Region | 'All regions'; comparison: VarianceComparison };

export function TrendChart({ region, comparison }: Props) {
  const series = useMemo(() => {
    const baseKey = comparison === COMPARISON_OPTIONS[1] ? 'budget' : 'prior';
    return trendData.map((point) => ({
      month: point.month,
      current: point.current,
      baseline: point[baseKey],
    }));
  }, [comparison]);

  const min = Math.floor(Math.min(...series.map((p) => p.baseline)) * 2) / 2 - .5;
  const max = Math.ceil(Math.max(...series.map((p) => p.current)) * 2) / 2 + .5;
  const x = (i: number) => 45 + (i * 540) / (series.length - 1);
  const y = (value: number) => 194 - ((value - min) / (max - min)) * 158;
  const currentPath = series.map((p, i) => `${i ? 'L' : 'M'} ${x(i)} ${y(p.current)}`).join(' ');
  const basePath = series.map((p, i) => `${i ? 'L' : 'M'} ${x(i)} ${y(p.baseline)}`).join(' ');
  const areaPath = `${currentPath} L ${x(series.length - 1)} 194 L ${x(0)} 194 Z`;
  return (
    <section className="panel chart-panel" data-testid="chart-depreciation-trend">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">Monthly run rate · USD millions</div>
          <h2>Depreciation trend</h2>
        </div>
        <div className="chart-legend" aria-label="Chart legend">
          <span><i className="legend-dot legend-current" />Consolidated current forecast</span>
          <span><i className="legend-dot legend-baseline" />{comparison === COMPARISON_OPTIONS[1] ? 'Approved budget' : 'Prior month'}</span>
        </div>
      </div>
      <div className="chart-wrap">
        <svg viewBox="0 0 620 238" role="img" aria-label={`Illustrative consolidated FY2026 depreciation trend; region filter is ${region}`}>
          <defs>
            <linearGradient id="trend-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#2f75b8" stopOpacity=".16" />
              <stop offset="100%" stopColor="#2f75b8" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3].map((n) => {
            const yy = 40 + n * 45;
            const value = max - ((max - min) * n) / 3;
            return <g key={n}><line x1="43" x2="596" y1={yy} y2={yy} className="chart-grid" /><text x="0" y={yy + 3} className="chart-label">{value.toFixed(1)}</text></g>;
          })}
          <path d={areaPath} fill="url(#trend-fill)" />
          <path d={basePath} fill="none" stroke="#a8b9c9" strokeWidth="2" strokeDasharray="5 5" />
          <path d={currentPath} fill="none" stroke="#2d72af" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          {series.map((point, i) => <circle key={point.month} cx={x(i)} cy={y(point.current)} r={i === 5 ? 4 : 2.5} fill="#2d72af" stroke="white" strokeWidth="2" />)}
          {series.map((point, i) => <text key={`m-${point.month}`} x={x(i)} y="222" textAnchor="middle" className="chart-label">{point.month}</text>)}
        </svg>
      </div>
      <div className="chart-note"><span className="note-bullet" />Consolidated illustrative trend · FY2026 · region filter: {region}</div>
    </section>
  );
}

export function UploadedTrendChart({
  region,
  comparison,
  series,
}: Props & { series: UploadedTrendValue[] }) {
  const baselineLabel =
    comparison === COMPARISON_OPTIONS[1] ? 'Approved budget' : 'Prior month';
  const values = series.map((point) => ({
    month: point.month,
    current: point.currentUsd / 1_000_000,
    baseline: point.comparisonUsd / 1_000_000,
  }));
  const rawMin = Math.min(...values.flatMap((point) => [point.current, point.baseline]));
  const rawMax = Math.max(...values.flatMap((point) => [point.current, point.baseline]));
  let min = Math.floor(rawMin * 2) / 2;
  let max = Math.ceil(rawMax * 2) / 2;
  if (max === min) {
    min -= 0.5;
    max += 0.5;
  }
  const x = (index: number) => 45 + (index * 540) / (values.length - 1);
  const y = (value: number) => 194 - ((value - min) / (max - min)) * 158;
  const currentPath = values
    .map((point, index) => `${index ? 'L' : 'M'} ${x(index)} ${y(point.current)}`)
    .join(' ');
  const comparisonPath = values
    .map((point, index) => `${index ? 'L' : 'M'} ${x(index)} ${y(point.baseline)}`)
    .join(' ');
  const areaPath = `${currentPath} L ${x(values.length - 1)} 194 L ${x(0)} 194 Z`;

  return (
    <section className="panel chart-panel" data-testid="chart-depreciation-trend">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">Monthly run rate · USD millions</div>
          <h2>Depreciation trend</h2>
        </div>
        <div className="chart-legend" aria-label="Chart legend">
          <span><i className="legend-dot legend-current" />Current forecast</span>
          <span><i className="legend-dot legend-baseline" />{baselineLabel}</span>
        </div>
      </div>
      <div className="chart-wrap">
        <svg
          viewBox="0 0 620 238"
          role="img"
          aria-label={`Uploaded FY2026 depreciation trend for ${region}, compared with ${baselineLabel}`}
          data-testid="svg-uploaded-depreciation-trend"
        >
          <defs>
            <linearGradient id="uploaded-trend-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#2f75b8" stopOpacity=".16" />
              <stop offset="100%" stopColor="#2f75b8" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3].map((tick) => {
            const yy = 40 + tick * 45;
            const value = max - ((max - min) * tick) / 3;
            return <g key={tick}>
              <line x1="43" x2="596" y1={yy} y2={yy} className="chart-grid" />
              <text x="0" y={yy + 3} className="chart-label">{value.toFixed(1)}</text>
            </g>;
          })}
          <path d={areaPath} fill="url(#uploaded-trend-fill)" />
          <path d={comparisonPath} fill="none" stroke="#a8b9c9" strokeWidth="2" strokeDasharray="5 5" />
          <path d={currentPath} fill="none" stroke="#2d72af" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          {values.map((point, index) => <circle
            key={point.month}
            cx={x(index)}
            cy={y(point.current)}
            r={index === 9 ? 4 : 2.5}
            fill="#2d72af"
            stroke="white"
            strokeWidth="2"
          />)}
          {values.map((point, index) => <text
            key={`uploaded-month-${point.month}`}
            x={x(index)}
            y="222"
            textAnchor="middle"
            className="chart-label"
          >{point.month}</text>)}
        </svg>
      </div>
      <div className="chart-note">
        <span className="note-bullet" />
        Uploaded schedule values · Jan–Oct actuals · Nov–Dec forecast · region: {region}
      </div>
    </section>
  );
}

const regionColors: Record<Region, string> = {
  Americas: '#315f8c',
  EMEA: '#5b8ab2',
  APAC: '#9ab8d0',
};

export function RegionChart({ region, comparison, onSelect }: { region: Region | 'All regions'; comparison: VarianceComparison; onSelect: (region: Region | 'All regions') => void }) {
  const allRows = getRegionalVarianceBreakdown(comparison);
  const visible = region === 'All regions' ? allRows : allRows.filter((item) => item.region === region);
  const maxMagnitude = Math.max(1, ...allRows.map((item) => Math.abs(item.varianceUsd)));
  const visibleTotal = visible.reduce((sum, item) => sum + item.varianceUsd, 0);
  return (
    <section className="panel region-chart-panel" data-testid="chart-region-variance">
      <div className="panel-heading">
        <div><div className="eyebrow">Variance to selected baseline</div><h2>By region</h2></div>
        <span className="unit-label">USD thousands</span>
      </div>
      <div className="region-bars">
        {visible.map((item) => (
          <button className="region-bar-row" key={item.region} onClick={() => onSelect(item.region)} data-testid={`button-region-chart-${item.region.toLowerCase()}`}>
            <span className="region-bar-name">{item.region}</span>
            <span className="region-bar-track"><span className="region-bar-fill" style={{ width: `${(Math.abs(item.varianceUsd) / maxMagnitude) * 100}%`, backgroundColor: regionColors[item.region] }} /></span>
            <span className={`region-bar-value mono ${item.varianceUsd < 0 ? 'negative' : ''}`}>{item.varianceUsd > 0 ? '+' : item.varianceUsd < 0 ? '−' : ''}${(Math.abs(item.varianceUsd) / 1000).toLocaleString()}k</span>
          </button>
        ))}
      </div>
      <div className="region-total"><span>{region === 'All regions' ? 'Consolidated variance' : 'Selected region variance'}</span><strong className="mono">{visibleTotal < 0 ? '−' : ''}${(Math.abs(visibleTotal) / 1000).toLocaleString()}k</strong></div>
      <div className="chart-note">Click a region to filter the workspace · Illustrative sample data</div>
    </section>
  );
}

export function VarianceBridge() {
  const priorSummary = getFinancialSummary(COMPARISON_OPTIONS[0]);
  const items = [
    { label: 'Prior month forecast', value: priorSummary.comparisonForecastUsd / 1000, kind: 'base' },
    ...priorMonthMovements.map((movement) => ({
      label: movement.driver,
      value: movement.impact / 1000,
      kind: movement.impact < 0 ? 'down' : 'up',
    })),
  ];
  const total = items.reduce((balance, item, index) => index === 0 ? item.value : balance + item.value, 0);
  const max = Math.ceil(Math.max(...items.map((item) => Math.abs(item.value))) / 100) * 100;
  return (
    <section className="panel bridge-panel" data-testid="chart-variance-bridge">
      <div className="panel-heading"><div><div className="eyebrow">Prior month movement · USD thousands</div><h2>What moved the forecast</h2></div><span className="sample-chip">Illustrative</span></div>
      <div className="bridge-list">
        {items.map((item, i) => {
          const value = i === 0 ? item.value : Math.abs(item.value);
          const width = Math.max(5, (value / max) * 100);
          const Icon = item.kind === 'up' ? ArrowUpRight : ArrowDownRight;
          return <div className="bridge-row" key={item.label}>
            <span className="bridge-label">{item.label}</span>
            <span className="bridge-track"><span className={`bridge-bar bridge-${item.kind}`} style={{ width: `${width}%` }} /></span>
            <span className={`bridge-value mono ${item.kind === 'down' ? 'negative' : ''}`}>{item.kind !== 'base' && <Icon size={13} />}{item.kind === 'base' ? '' : item.value > 0 ? '+' : '−'}${Math.abs(item.value).toLocaleString()}</span>
          </div>;
        })}
      </div>
      <div className="bridge-total"><span>Current forecast</span><strong className="mono">${total.toLocaleString()}k</strong></div>
      <p className="chart-note">Driver attribution is illustrative and not generated by an AI analysis service.</p>
    </section>
  );
}
