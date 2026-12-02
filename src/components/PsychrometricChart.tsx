import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { HourlyChartSample, StrategyId, StrategyResult } from '../../shared/types.ts';
import { computeRhCurve, humidityRatioGPerKg, pressureFromElevation } from '../../shared/psychrometrics.ts';

interface Props {
  hourlySamples: HourlyChartSample[];
  strategies: StrategyResult[];
  elevationM: number;
  activeStrategyIds: Set<StrategyId>;
  onToggleStrategy: (id: StrategyId) => void;
}

const T_MIN = -10;
const T_MAX = 48;
const W_MIN = 0;
const W_MAX = 28;

export const PsychrometricChart: React.FC<Props> = ({
  hourlySamples,
  strategies,
  elevationM,
  activeStrategyIds,
  onToggleStrategy,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hovered, setHovered] = useState<{ t: number; w: number; rh: number } | null>(null);

  const width = 760;
  const height = 470;
  const pad = { top: 20, right: 54, bottom: 48, left: 26 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const pressurePa = useMemo(() => pressureFromElevation(elevationM), [elevationM]);

  const xOf = (t: number) => pad.left + ((t - T_MIN) / (T_MAX - T_MIN)) * plotW;
  const yOf = (w: number) => pad.top + plotH - ((w - W_MIN) / (W_MAX - W_MIN)) * plotH;

  // Draw 4,380+ hourly climate points onto crisp HTML5 canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    for (const pt of hourlySamples) {
      if (pt.t < T_MIN || pt.t > T_MAX || pt.w < W_MIN || pt.w > W_MAX) continue;
      const x = xOf(pt.t);
      const y = yOf(pt.w);
      if (pt.zone === 'comfort') {
        ctx.fillStyle = 'rgba(16, 185, 129, 0.55)';
      } else if (pt.zone === 'hot') {
        ctx.fillStyle = 'rgba(220, 38, 38, 0.45)';
      } else {
        ctx.fillStyle = 'rgba(37, 99, 235, 0.42)';
      }
      ctx.beginPath();
      ctx.arc(x, y, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [hourlySamples]);

  const rhCurves = useMemo(() => {
    return [10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((rh) => ({
      rh,
      pts: computeRhCurve(rh, T_MIN, T_MAX, 1, pressurePa, W_MAX),
    }));
  }, [pressurePa]);

  const polylinePath = (pts: Array<{ t: number; w: number }>) => {
    if (pts.length === 0) return '';
    return pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xOf(p.t).toFixed(1)} ${yOf(p.w).toFixed(1)}`).join(' ');
  };

  const polygonPath = (pts: Array<{ t: number; w: number }>) => {
    if (pts.length < 3) return '';
    return (
      pts
        .map((p, idx) => {
          const ct = Math.max(T_MIN, Math.min(T_MAX, p.t));
          const cw = Math.max(W_MIN, Math.min(W_MAX, p.w));
          return `${idx === 0 ? 'M' : 'L'} ${xOf(ct).toFixed(1)} ${yOf(cw).toFixed(1)}`;
        })
        .join(' ') + ' Z'
    );
  };

  const tempTicks = [-10, -5, 0, 5, 10, 15, 20, 25, 30, 35, 40, 45];
  const wTicks = [0, 4, 8, 12, 16, 20, 24, 28];

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * width;
    const sy = ((e.clientY - rect.top) / rect.height) * height;
    const t = T_MIN + ((sx - pad.left) / plotW) * (T_MAX - T_MIN);
    const w = W_MAX - ((sy - pad.top) / plotH) * (W_MAX - W_MIN);
    if (t >= T_MIN && t <= T_MAX && w >= W_MIN && w <= W_MAX) {
      const wSat = humidityRatioGPerKg(t, 100, pressurePa);
      const rh = Math.min(100, Math.max(0, (w / Math.max(0.01, wSat)) * 100));
      setHovered({ t: Number(t.toFixed(1)), w: Number(w.toFixed(1)), rh: Math.round(rh) });
    } else {
      setHovered(null);
    }
  };

  return (
    <div style={{ position: 'relative', width: '100%' }}>
      <div style={{ position: 'relative', width: '100%', aspectRatio: `${width} / ${height}` }}>
        <canvas
          ref={canvasRef}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
          }}
        />
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHovered(null)}
        >
          {/* Grid lines */}
          {tempTicks.map((t) => (
            <g key={`t-${t}`}>
              <line
                x1={xOf(t)}
                y1={pad.top}
                x2={xOf(t)}
                y2={pad.top + plotH}
                stroke="#e5e2d9"
                strokeWidth="1"
              />
              <text
                x={xOf(t)}
                y={height - 22}
                textAnchor="middle"
                fontSize="11"
                fill="#5c584f"
              >
                {t}°
              </text>
            </g>
          ))}

          {wTicks.map((w) => (
            <g key={`w-${w}`}>
              <line
                x1={pad.left}
                y1={yOf(w)}
                x2={pad.left + plotW}
                y2={yOf(w)}
                stroke="#e5e2d9"
                strokeWidth="1"
              />
              <text
                x={width - 8}
                y={yOf(w) + 4}
                textAnchor="end"
                fontSize="11"
                fill="#5c584f"
              >
                {w}
              </text>
            </g>
          ))}

          {/* RH curves */}
          {rhCurves.map(({ rh, pts }) => {
            const labelPt = pts[Math.floor(pts.length * 0.72)];
            return (
              <g key={`rh-${rh}`}>
                <path
                  d={polylinePath(pts)}
                  fill="none"
                  stroke={rh === 100 ? '#334155' : '#cbd5e1'}
                  strokeWidth={rh === 100 ? 2 : 1}
                  strokeDasharray={rh === 100 ? undefined : '3 3'}
                />
                {labelPt && rh % 20 === 0 && rh < 100 && (
                  <text
                    x={xOf(labelPt.t)}
                    y={yOf(labelPt.w) - 3}
                    fontSize="9.5"
                    fill="#64748b"
                  >
                    {rh}%
                  </text>
                )}
              </g>
            );
          })}

          {/* Selected Climate Consultant Strategy Polygons */}
          {strategies
            .filter((s) => activeStrategyIds.has(s.id) && s.polygon.length >= 3)
            .map((s) => (
              <path
                key={s.id}
                d={polygonPath(s.polygon)}
                fill={s.color}
                fillOpacity={s.id === 'comfort' ? 0.25 : 0.16}
                stroke={s.color}
                strokeWidth={s.id === 'comfort' ? 2.4 : 1.7}
                style={{ cursor: 'pointer' }}
                onClick={() => onToggleStrategy(s.id)}
              >
                <title>
                  {s.number}. {s.nameFa} ({s.percent}% — {s.hours} ساعت)
                </title>
              </path>
            ))}

          {/* Axis Labels */}
          <text
            x={pad.left + plotW / 2}
            y={height - 4}
            textAnchor="middle"
            fontSize="12"
            fontWeight="700"
            fill="#1c1b18"
          >
            دمای خشک هوا — Dry Bulb Temperature (°C)
          </text>
          <text
            x={width - 12}
            y={14}
            textAnchor="end"
            fontSize="10.5"
            fontWeight="700"
            fill="#1c1b18"
          >
            رطوبت مطلق (g/kg)
          </text>

          {/* Plot frame */}
          <rect
            x={pad.left}
            y={pad.top}
            width={plotW}
            height={plotH}
            fill="none"
            stroke="#94a3b8"
            strokeWidth="1.2"
          />
        </svg>
      </div>

      {/* Footer Legend & Live Probe */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
          marginTop: 8,
          fontSize: '0.78rem',
          color: 'var(--text-muted)',
        }}
      >
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          <span>
            <strong style={{ color: '#10b981' }}>●</strong> ساعات آسایش طبیعی
          </span>
          <span>
            <strong style={{ color: '#dc2626' }}>●</strong> ساعات گرم‌تر از آسایش
          </span>
          <span>
            <strong style={{ color: '#2563eb' }}>●</strong> ساعات سردتر از آسایش
          </span>
        </div>
        <div style={{ fontWeight: 700, color: 'var(--text)' }}>
          {hovered
            ? `نقطه اشاره‌گر: دما ${hovered.t}°C | رطوبت نسبی ${hovered.rh}% | رطوبت مطلق ${hovered.w} g/kg`
            : 'نشانگر ماوس را روی نمودار ببرید یا راهبردها را از فهرست روشن/خاموش کنید'}
        </div>
      </div>
    </div>
  );
};
