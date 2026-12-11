import { useMemo, useRef, useState } from 'react';
import { cx, formatNumber } from '../format';

export interface Point {
  x: number;
  y: number;
}

interface LineChartProps {
  points: Point[];
  height?: number;
  format?: (value: number) => string;
  formatX?: (value: number) => string;
  color?: string;
  emptyLabel?: string;
}

function smoothPath(points: Point[]): string {
  if (!points.length) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  const path: string[] = [`M ${points[0].x} ${points[0].y}`];
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const t = 0.18;
    const c1x = p1.x + (p2.x - p0.x) * t;
    const c1y = p1.y + (p2.y - p0.y) * t;
    const c2x = p2.x - (p3.x - p1.x) * t;
    const c2y = p2.y - (p3.y - p1.y) * t;
    path.push(`C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`);
  }
  return path.join(' ');
}

export function LineChart({
  points,
  height = 230,
  format = formatNumber,
  formatX = (value) => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  color = '#a78bfa',
  emptyLabel = 'Waiting for data…',
}: LineChartProps) {
  const [hover, setHover] = useState<number | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const width = 900;
  const pad = { top: 18, right: 16, bottom: 26, left: 56 };

  const model = useMemo(() => {
    if (points.length < 1) return null;
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    let minX = Math.min(...xs);
    let maxX = Math.max(...xs);
    let minY = Math.min(...ys);
    let maxY = Math.max(...ys);

    if (maxX === minX) {
      minX -= 30_000;
      maxX += 30_000;
    }
    if (maxY === minY) {
      maxY += Math.max(10, Math.abs(maxY) * 0.08 || 10);
      minY = Math.max(0, minY - Math.max(10, Math.abs(minY) * 0.08 || 10));
    } else {
      const span = maxY - minY;
      maxY += span * 0.12;
      minY = Math.max(0, minY - span * 0.18);
    }

    const innerW = width - pad.left - pad.right;
    const innerH = height - pad.top - pad.bottom;
    const sx = (value: number) => pad.left + ((value - minX) / (maxX - minX)) * innerW;
    const sy = (value: number) => pad.top + innerH - ((value - minY) / (maxY - minY)) * innerH;

    const mapped = points.map((point) => ({ x: sx(point.x), y: sy(point.y), raw: point }));
    const ticks = 4;
    const yTicks = Array.from({ length: ticks + 1 }, (_, index) => {
      const value = minY + ((maxY - minY) * index) / ticks;
      return { value, y: sy(value) };
    });

    return {
      mapped,
      path: smoothPath(mapped),
      area: `${smoothPath(mapped)} L ${mapped[mapped.length - 1].x} ${pad.top + innerH} L ${mapped[0].x} ${
        pad.top + innerH
      } Z`,
      yTicks,
      minX,
      maxX,
      innerH,
      sx,
      sy,
    };
  }, [points, height]);

  if (!model) {
    return (
      <div className="chart-empty" style={{ height }}>
        {emptyLabel}
      </div>
    );
  }

  const active = hover !== null ? model.mapped[hover] : null;

  return (
    <div className="chart" ref={wrapRef}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="chart-svg"
        style={{ height }}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const x = ((event.clientX - rect.left) / rect.width) * width;
          let best = 0;
          let bestDistance = Infinity;
          model.mapped.forEach((point, index) => {
            const distance = Math.abs(point.x - x);
            if (distance < bestDistance) {
              bestDistance = distance;
              best = index;
            }
          });
          setHover(best);
        }}
      >
        <defs>
          <linearGradient id="line-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.32" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>

        {model.yTicks.map((tick, index) => (
          <g key={index}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={tick.y}
              y2={tick.y}
              className="chart-grid"
            />
            <text x={pad.left - 10} y={tick.y + 4} textAnchor="end" className="chart-axis">
              {format(tick.value)}
            </text>
          </g>
        ))}

        <path d={model.area} fill="url(#line-fill)" />
        <path
          d={model.path}
          fill="none"
          stroke={color}
          strokeWidth="2.2"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />

        <text x={pad.left} y={height - 6} className="chart-axis" textAnchor="start">
          {formatX(model.minX)}
        </text>
        <text x={width - pad.right} y={height - 6} className="chart-axis" textAnchor="end">
          {formatX(model.maxX)}
        </text>

        {active ? (
          <g>
            <line
              x1={active.x}
              x2={active.x}
              y1={pad.top}
              y2={pad.top + model.innerH}
              className="chart-cursor"
            />
            <circle cx={active.x} cy={active.y} r="4.5" fill={color} stroke="#0a0c14" strokeWidth="2" />
          </g>
        ) : null}
      </svg>

      {active ? (
        <div
          className={cx('chart-tooltip', active.x > width * 0.66 && 'flip')}
          style={{ left: `${(active.x / width) * 100}%` }}
        >
          <strong>{format(active.raw.y)}</strong>
          <span>{new Date(active.raw.x).toLocaleString()}</span>
        </div>
      ) : null}
    </div>
  );
}

export function Sparkline({
  values,
  width = 120,
  height = 34,
  color = '#a78bfa',
}: {
  values: number[];
  width?: number;
  height?: number;
  color?: string;
}) {
  if (values.length < 2) return <div className="sparkline-empty" style={{ width, height }} />;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const step = width / (values.length - 1);
  const points = values.map((value, index) => ({
    x: index * step,
    y: height - 3 - ((value - min) / span) * (height - 6),
  }));
  return (
    <svg width={width} height={height} className="sparkline" aria-hidden="true">
      <path
        d={smoothPath(points)}
        fill="none"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Donut({
  value,
  total,
  label,
  size = 116,
  color = '#a78bfa',
  track = 'rgba(255,255,255,0.07)',
}: {
  value: number;
  total: number;
  label: string;
  size?: number;
  color?: string;
  track?: string;
}) {
  const ratio = total > 0 ? Math.max(0, Math.min(1, value / total)) : 0;
  const radius = size / 2 - 9;
  const circumference = 2 * Math.PI * radius;
  return (
    <div className="donut" style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={track}
          strokeWidth="8"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={`${circumference * ratio} ${circumference}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="donut-label">
        <strong>{label}</strong>
        <span>{Math.round(ratio * 100)}%</span>
      </div>
    </div>
  );
}

export function MiniBars({
  data,
  colors,
}: {
  data: Array<{ label: string; value: number }>;
  colors?: Record<string, string>;
}) {
  const max = Math.max(1, ...data.map((entry) => entry.value));
  const palette = ['#f87171', '#fb923c', '#facc15', '#4ade80', '#22d3ee', '#a78bfa', '#f472b6', '#e879f9'];
  return (
    <div className="mini-bars">
      {data.map((entry, index) => (
        <div className="mini-bar" key={entry.label}>
          <span className="mini-bar-label">{entry.label}</span>
          <div className="mini-bar-track">
            <div
              className="mini-bar-fill"
              style={{
                width: `${Math.max(2, (entry.value / max) * 100)}%`,
                background: colors?.[entry.label] ?? palette[index % palette.length],
              }}
            />
          </div>
          <span className="mini-bar-value mono">{formatNumber(entry.value)}</span>
        </div>
      ))}
    </div>
  );
}
