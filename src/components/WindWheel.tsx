import React from 'react';
import type { WindSector } from '../../shared/types.ts';

interface Props {
  sectors: WindSector[];
  dominantFa: string;
  summerWindFa: string;
  winterWindFa: string;
}

export const WindWheel: React.FC<Props> = ({
  sectors,
  dominantFa,
  summerWindFa,
  winterWindFa,
}) => {
  const size = 380;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = 142;

  const maxPct = Math.max(8, ...sectors.map((s) => s.percent));

  const polarToXY = (deg: number, r: number) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  };

  const wedgePath = (azDeg: number, rInner: number, rOuter: number) => {
    const half = 9.5;
    const p1 = polarToXY(azDeg - half, rInner);
    const p2 = polarToXY(azDeg - half, rOuter);
    const p3 = polarToXY(azDeg + half, rOuter);
    const p4 = polarToXY(azDeg + half, rInner);
    return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} L ${p2.x.toFixed(1)} ${p2.y.toFixed(
      1
    )} A ${rOuter} ${rOuter} 0 0 1 ${p3.x.toFixed(1)} ${p3.y.toFixed(1)} L ${p4.x.toFixed(
      1
    )} ${p4.y.toFixed(1)} A ${rInner} ${rInner} 0 0 0 ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Z`;
  };

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">گلباد حرارتی ۱۶ جهته (Wind Wheel)</h3>
          <p className="card-subtitle">فراوانی جهت وزش باد به تفکیک دمای سرد، آسایش و گرم</p>
        </div>
        <span className="badge badge-info">باد غالب: {dominantFa}</span>
      </div>

      <svg viewBox={`0 0 ${size} ${size}`} style={{ width: '100%', maxWidth: 380, display: 'block', margin: '0 auto' }}>
        {/* Concentric rings */}
        {[0.25, 0.5, 0.75, 1].map((frac, idx) => (
          <g key={idx}>
            <circle
              cx={cx}
              cy={cy}
              r={maxR * frac}
              fill="none"
              stroke="#e2ded5"
              strokeDasharray={idx < 3 ? '3 3' : undefined}
            />
            <text
              x={cx + 4}
              y={cy - maxR * frac + 11}
              fontSize="9.5"
              fill="#858075"
            >
              {Math.round(maxPct * frac)}%
            </text>
          </g>
        ))}

        {/* Axes */}
        {[0, 45, 90, 135].map((deg) => {
          const a = polarToXY(deg, maxR);
          const b = polarToXY(deg + 180, maxR);
          return <line key={deg} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#ebe7df" />;
        })}

        {/* Stacked Thermal Wedges */}
        {sectors.map((sec) => {
          if (sec.totalHours === 0) return null;
          const totalR = (sec.percent / maxPct) * maxR;
          const rCold = totalR * (sec.coldHours / sec.totalHours);
          const rComf = rCold + totalR * (sec.comfortHours / sec.totalHours);
          const rHot = totalR;

          return (
            <g key={sec.index}>
              {sec.coldHours > 0 && (
                <path d={wedgePath(sec.azimuthDeg, 4, Math.max(5, rCold))} fill="#3b82f6" fillOpacity="0.8">
                  <title>
                    {sec.labelFa}: کل {sec.percent}% ({sec.avgSpeed} m/s) — سرد {sec.coldHours} ساعت
                  </title>
                </path>
              )}
              {sec.comfortHours > 0 && (
                <path
                  d={wedgePath(sec.azimuthDeg, Math.max(4, rCold), Math.max(5, rComf))}
                  fill="#10b981"
                  fillOpacity="0.85"
                >
                  <title>
                    {sec.labelFa}: آسایش {sec.comfortHours} ساعت (میانگین سرعت {sec.avgSpeed} m/s)
                  </title>
                </path>
              )}
              {sec.hotHours > 0 && (
                <path
                  d={wedgePath(sec.azimuthDeg, Math.max(4, rComf), Math.max(5, rHot))}
                  fill="#ef4444"
                  fillOpacity="0.8"
                >
                  <title>{sec.labelFa}: گرم {sec.hotHours} ساعت</title>
                </path>
              )}
            </g>
          );
        })}

        {/* Compass Labels */}
        {[
          { deg: 0, label: 'N شمال' },
          { deg: 90, label: 'E شرق' },
          { deg: 180, label: 'S جنوب' },
          { deg: 270, label: 'W غرب' },
        ].map((c) => {
          const p = polarToXY(c.deg, maxR + 22);
          return (
            <text
              key={c.deg}
              x={p.x}
              y={p.y + 4}
              textAnchor="middle"
              fontSize="11.5"
              fontWeight="800"
              fill="#1c1b18"
            >
              {c.label}
            </text>
          );
        })}
      </svg>

      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          gap: 14,
          fontSize: '0.78rem',
          color: 'var(--text-muted)',
          marginTop: 6,
          flexWrap: 'wrap',
        }}
      >
        <span>
          <strong style={{ color: '#3b82f6' }}>■</strong> باد سرد (&lt;18°C)
        </span>
        <span>
          <strong style={{ color: '#10b981' }}>■</strong> باد مطلوب آسایش (18–26°C)
        </span>
        <span>
          <strong style={{ color: '#ef4444' }}>■</strong> باد گرم (&gt;26°C)
        </span>
      </div>

      <div
        style={{
          marginTop: 12,
          padding: '10px 12px',
          borderRadius: 10,
          background: 'var(--surface-alt)',
          fontSize: '0.82rem',
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
        }}
      >
        <div>
          <strong>باد مطلوب تابستانی (کوران):</strong> از سمت <span className="badge badge-emerald">{summerWindFa}</span>
        </div>
        <div>
          <strong>باد سرد زمستانی (نیازمند بادشکن):</strong> از سمت <span className="badge badge-info">{winterWindFa}</span>
        </div>
      </div>
    </div>
  );
};
