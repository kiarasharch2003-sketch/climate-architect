import React from 'react';
import type { MonthlyStats } from '../../shared/types.ts';

interface Props {
  monthly: MonthlyStats[];
  comfortRangeC: [number, number];
}

export const MonthlyCharts: React.FC<Props> = ({ monthly, comfortRangeC }) => {
  const w = 620;
  const h = 270;
  const pad = { top: 18, right: 20, bottom: 42, left: 42 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  // Temperature Range Chart (Climate Consultant style)
  const minT = Math.min(-10, Math.floor(Math.min(...monthly.map((m) => m.minTemp)) / 5) * 5 - 5);
  const maxT = Math.max(45, Math.ceil(Math.max(...monthly.map((m) => m.maxTemp)) / 5) * 5 + 5);
  const yTemp = (t: number) => pad.top + plotH - ((t - minT) / (maxT - minT)) * plotH;

  const tempTicks: number[] = [];
  for (let t = minT; t <= maxT; t += 10) tempTicks.push(t);

  // Solar Radiation Chart
  const maxGhi = Math.max(250, Math.ceil(Math.max(...monthly.map((m) => m.ghiKwhM2)) / 50) * 50);
  const yRad = (r: number) => pad.top + plotH - (r / maxGhi) * plotH;
  const radTicks = [0, Math.round(maxGhi * 0.25), Math.round(maxGhi * 0.5), Math.round(maxGhi * 0.75), maxGhi];

  const colW = plotW / Math.max(1, monthly.length);

  return (
    <div className="grid-2">
      {/* Chart 1: Monthly Temperature Range + Comfort Band */}
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">بازه دمای ماهانه و نوار آسایش (Temperature Range)</h3>
            <p className="card-subtitle">
              کمینه مطلق، میانگین کمینه تا بیشینه روزانه (نوار تیره)، میانگین ماهانه و بیشینه مطلق (°C)
            </p>
          </div>
          <span className="badge badge-emerald">
            آسایش: {comfortRangeC[0]}–{comfortRangeC[1]}°C
          </span>
        </div>

        <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 'auto' }}>
          {/* Horizontal grid */}
          {tempTicks.map((t) => (
            <g key={t}>
              <line
                x1={pad.left}
                y1={yTemp(t)}
                x2={w - pad.right}
                y2={yTemp(t)}
                stroke={t === 0 ? '#94a3b8' : '#e5e2d9'}
                strokeDasharray={t === 0 ? '4 2' : undefined}
              />
              <text x={pad.left - 8} y={yTemp(t) + 4} textAnchor="end" fontSize="10.5" fill="#5c584f">
                {t}°
              </text>
            </g>
          ))}

          {/* Green Comfort Band */}
          <rect
            x={pad.left}
            y={yTemp(comfortRangeC[1])}
            width={plotW}
            height={Math.max(2, yTemp(comfortRangeC[0]) - yTemp(comfortRangeC[1]))}
            fill="#10b981"
            fillOpacity="0.18"
            stroke="#10b981"
            strokeWidth="1"
            strokeDasharray="4 3"
          />

          {/* Monthly bars */}
          {monthly.map((m, i) => {
            const cx = pad.left + (i + 0.5) * colW;
            const yAbsMax = yTemp(m.maxTemp);
            const yAbsMin = yTemp(m.minTemp);
            const yMeanMax = yTemp(m.meanMaxTemp);
            const yMeanMin = yTemp(m.meanMinTemp);
            const yMean = yTemp(m.meanTemp);

            return (
              <g key={m.month}>
                {/* Extreme range thin bar */}
                <line
                  x1={cx}
                  y1={yAbsMax}
                  x2={cx}
                  y2={yAbsMin}
                  stroke="#94a3b8"
                  strokeWidth="2"
                />
                <circle cx={cx} cy={yAbsMax} r="2.8" fill="#dc2626" />
                <circle cx={cx} cy={yAbsMin} r="2.8" fill="#2563eb" />

                {/* Mean Daily Min to Mean Daily Max thick capsule */}
                <rect
                  x={cx - 8}
                  y={yMeanMax}
                  width={16}
                  height={Math.max(4, yMeanMin - yMeanMax)}
                  rx={4}
                  fill="#0f766e"
                  fillOpacity="0.78"
                >
                  <title>
                    {m.nameFa}: میانگین {m.meanTemp}°C | بازه روزانه {m.meanMinTemp}° تا {m.meanMaxTemp}° | مطلق {m.minTemp}° تا {m.maxTemp}° | رطوبت {m.meanRH}%
                  </title>
                </rect>

                {/* Mean dot */}
                <circle cx={cx} cy={yMean} r="3" fill="#fff" stroke="#134e4a" strokeWidth="1.5" />

                <text
                  x={cx}
                  y={h - 16}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#5c584f"
                >
                  {m.shortFa}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Chart 2: Monthly Solar Radiation (GHI & DNI) */}
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">تابش خورشیدی ماهانه (Radiation Range)</h3>
            <p className="card-subtitle">
              تابش کل افقی (GHI) و تابش مستقیم عمود (DNI) بر حسب کیلووات‌ساعت بر مترمربع (kWh/m²)
            </p>
          </div>
          <span className="badge badge-amber">kWh/m²</span>
        </div>

        <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 'auto' }}>
          {radTicks.map((r) => (
            <g key={r}>
              <line x1={pad.left} y1={yRad(r)} x2={w - pad.right} y2={yRad(r)} stroke="#e5e2d9" />
              <text x={pad.left - 8} y={yRad(r) + 4} textAnchor="end" fontSize="10.5" fill="#5c584f">
                {r}
              </text>
            </g>
          ))}

          {monthly.map((m, i) => {
            const cx = pad.left + (i + 0.5) * colW;
            const barW = Math.min(18, colW * 0.38);
            const ghiY = yRad(m.ghiKwhM2);
            const dniY = yRad(Math.min(maxGhi, m.dniKwhM2));

            return (
              <g key={m.month}>
                <rect
                  x={cx - barW - 1}
                  y={ghiY}
                  width={barW}
                  height={Math.max(2, pad.top + plotH - ghiY)}
                  rx={3}
                  fill="#f59e0b"
                >
                  <title>{m.nameFa} — تابش کل افقی (GHI): {m.ghiKwhM2} kWh/m²</title>
                </rect>
                <rect
                  x={cx + 1}
                  y={dniY}
                  width={barW}
                  height={Math.max(2, pad.top + plotH - dniY)}
                  rx={3}
                  fill="#ea580c"
                  fillOpacity="0.65"
                >
                  <title>{m.nameFa} — تابش مستقیم (DNI): {m.dniKwhM2} kWh/m²</title>
                </rect>
                <text x={cx} y={h - 16} textAnchor="middle" fontSize="10" fill="#5c584f">
                  {m.shortFa}
                </text>
              </g>
            );
          })}
        </svg>

        <div style={{ display: 'flex', gap: 16, fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 4 }}>
          <span>
            <strong style={{ color: '#f59e0b' }}>■</strong> تابش کل افقی (GHI)
          </span>
          <span>
            <strong style={{ color: '#ea580c' }}>■</strong> تابش مستقیم (DNI)
          </span>
        </div>
      </div>
    </div>
  );
};
