import { useMemo } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { trendData, type Region } from '@/data/sampleData';

type Props = { region: Region | 'All regions'; comparison: string };

const regionSeries = {
  Americas: { factor: 1.48, offset: 0 },
  EMEA: { factor: 0.91, offset: 0.25 },
  APAC: { factor: 0.67, offset: -0.05 },
  'All regions': { factor: 1, offset: 0 },
};

export function TrendChart({ region, comparison }: Props) {
  const series = useMemo(() => {
    const { factor, offset } = regionSeries[region];
    const baseKey = comparison.includes('Approved Budget') ? 'budget' : 'prior';
    return trendData.map((point) => ({
      month: point.month,
      current: point.current * factor + offset,
      baseline: point[baseKey] * factor + offset,
    }));
  }, [region, comparison]);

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
          <span><i className="legend-dot legend-current" />Current forecast</span>
          <span><i className="legend-dot legend-baseline" />{comparison.includes('Approved Budget') ? 'Approved budget' : 'Prior month'}</span>
        </div>
      </div>
      <div className="chart-wrap">
        <svg viewBox="0 0 620 238" role="img" aria-label={`Illustrative FY2026 depreciation trend for ${region}`}>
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
      <div className="chart-note"><span className="note-bullet" />All figures are illustrative sample data · FY2026 · {region}</div>
    </section>
  );
}

const regionBars = [
  { label: 'Americas', amount: 742, color: '#315f8c' },
  { label: 'EMEA', amount: 468, color: '#5b8ab2' },
  { label: 'APAC', amount: 326, color: '#9ab8d0' },
];

export function RegionChart({ region, onSelect }: { region: Region | 'All regions'; onSelect: (region: Region | 'All regions') => void }) {
  const visible = region === 'All regions' ? regionBars : regionBars.filter((r) => r.label === region);
  return (
    <section className="panel region-chart-panel" data-testid="chart-region-variance">
      <div className="panel-heading">
        <div><div className="eyebrow">Variance to selected baseline</div><h2>By region</h2></div>
        <span className="unit-label">USD thousands</span>
      </div>
      <div className="region-bars">
        {visible.map((item) => (
          <button className="region-bar-row" key={item.label} onClick={() => onSelect(item.label as Region)} data-testid={`button-region-chart-${item.label.toLowerCase()}`}>
            <span className="region-bar-name">{item.label}</span>
            <span className="region-bar-track"><span className="region-bar-fill" style={{ width: `${(item.amount / 742) * 100}%`, backgroundColor: item.color }} /></span>
            <span className="region-bar-value mono">+${item.amount.toLocaleString()}</span>
          </button>
        ))}
      </div>
      <div className="region-total"><span>Consolidated variance</span><strong className="mono">${(visible.reduce((sum, item) => sum + item.amount, 0)).toLocaleString()}k</strong></div>
      <div className="chart-note">Click a region to filter the workspace · Illustrative sample data</div>
    </section>
  );
}

export function VarianceBridge() {
  const items = [
    { label: 'Prior month forecast', value: 6420, kind: 'base' },
    { label: 'New assets', value: 438, kind: 'up' },
    { label: 'Useful-life changes', value: 216, kind: 'up' },
    { label: 'Retirements', value: -121, kind: 'down' },
    { label: 'FX & other', value: 84, kind: 'up' },
  ];
  const running: number[] = [];
  let total = items[0].value;
  items.forEach((item, i) => { if (i) total += item.value; running.push(total); });
  const max = 7600;
  return (
    <section className="panel bridge-panel" data-testid="chart-variance-bridge">
      <div className="panel-heading"><div><div className="eyebrow">Movement analysis · USD thousands</div><h2>What moved the forecast</h2></div><span className="sample-chip">Illustrative</span></div>
      <div className="bridge-list">
        {items.map((item, i) => {
          const value = i === 0 ? item.value : Math.abs(item.value);
          const width = Math.max(5, (value / max) * 100);
          const Icon = item.kind === 'up' ? ArrowUpRight : item.kind === 'down' ? ArrowDownRight : Minus;
          return <div className="bridge-row" key={item.label}>
            <span className="bridge-label">{item.label}</span>
            <span className="bridge-track"><span className={`bridge-bar bridge-${item.kind}`} style={{ width: `${width}%` }} /></span>
            <span className={`bridge-value mono ${item.kind === 'down' ? 'negative' : ''}`}><Icon size={13} />{item.kind === 'base' ? '' : item.value > 0 ? '+' : '−'}${Math.abs(item.value).toLocaleString()}</span>
          </div>;
        })}
      </div>
      <div className="bridge-total"><span>Current forecast</span><strong className="mono">${total.toLocaleString()}k</strong></div>
      <p className="chart-note">Driver attribution is illustrative and not generated by an AI analysis service.</p>
    </section>
  );
}
