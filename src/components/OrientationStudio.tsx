import React, { useMemo, useState } from 'react';
import type { OrientationAnalysis } from '../../shared/types.ts';

interface Props {
  orientation: OrientationAnalysis;
  aspectRatio: number;
  onAspectRatioChange: (ratio: number) => void;
  onApplyAzimuthToShading?: (azDeg: number) => void;
}

export const OrientationStudio: React.FC<Props> = ({
  orientation,
  aspectRatio,
  onAspectRatioChange,
  onApplyAzimuthToShading,
}) => {
  const [mode, setMode] = useState<'solar' | 'combined'>('solar');
  const bestRot =
    mode === 'solar'
      ? orientation.bestRotationFromSouthDeg
      : orientation.bestCombinedRotationFromSouthDeg;
  const bestAz =
    mode === 'solar'
      ? orientation.bestMainFacadeAzimuthDeg
      : orientation.bestCombinedAzimuthDeg;

  const [previewRotation, setPreviewRotation] = useState<number>(bestRot);

  React.useEffect(() => {
    setPreviewRotation(bestRot);
  }, [bestRot]);

  const currentPoint = useMemo(() => {
    return (
      orientation.scores.reduce((best, cur) =>
        Math.abs(cur.rotationFromSouthDeg - previewRotation) <
        Math.abs(best.rotationFromSouthDeg - previewRotation)
          ? cur
          : best
      ) ?? orientation.scores[0]
    );
  }, [orientation.scores, previewRotation]);

  const currentScore = mode === 'solar' ? currentPoint.netScore : currentPoint.combinedScore;

  const size = 380;
  const cx = size / 2;
  const cy = size / 2;
  const outerR = 140;

  const polar = (azDeg: number, r: number) => {
    const rad = ((azDeg - 90) * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  };

  const rectW = Math.min(110, 62 * Math.sqrt(aspectRatio));
  const rectH = rectW / Math.max(1, aspectRatio);
  const svgRotateDeg = -previewRotation;

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">شبیه‌ساز چرخش بهینه فرم ساختمان (Form Orientation)</h3>
          <p className="card-subtitle">
            مقایسه تعادل تابش خورشید و هم‌راستایی با باد غالب در تمام زوایای چرخش
          </p>
        </div>
        <span className="badge badge-amber">بهینه: {bestAz}°</span>
      </div>

      {/* Mode Switcher: Solar-Only vs Solar + Wind */}
      <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`btn ${mode === 'solar' ? 'btn-primary' : 'btn-outline'}`}
          style={{ padding: '5px 11px', fontSize: '0.78rem' }}
          onClick={() => setMode('solar')}
        >
          بهینه‌سازی خورشیدی ({orientation.bestMainFacadeAzimuthDeg}°)
        </button>
        <button
          type="button"
          className={`btn ${mode === 'combined' ? 'btn-primary' : 'btn-outline'}`}
          style={{ padding: '5px 11px', fontSize: '0.78rem' }}
          onClick={() => setMode('combined')}
        >
          بهینه‌سازی ترکیبی: خورشید + باد غالب ({orientation.bestCombinedAzimuthDeg}°)
        </button>
      </div>

      <svg
        viewBox={`0 0 ${size} ${size}`}
        style={{ width: '100%', maxWidth: 380, display: 'block', margin: '0 auto' }}
      >
        <circle cx={cx} cy={cy} r={outerR} fill="#faf9f5" stroke="#cdc7ba" strokeWidth="1.5" />
        <circle cx={cx} cy={cy} r={outerR * 0.68} fill="none" stroke="#e5e2d9" strokeDasharray="3 3" />

        {orientation.scores.map((s) => {
          const sc = mode === 'solar' ? s.netScore : s.combinedScore;
          const r = outerR * (0.58 + 0.42 * (sc / 100));
          const p = polar(s.azimuthDeg, r);
          const isBest = s.azimuthDeg === bestAz;
          const color = sc >= 85 ? '#059669' : sc >= 55 ? '#f59e0b' : '#ef4444';
          return (
            <circle
              key={s.azimuthDeg}
              cx={p.x}
              cy={p.y}
              r={isBest ? 6 : 3.6}
              fill={color}
              stroke={isBest ? '#134e4a' : 'none'}
              strokeWidth={isBest ? 2 : 0}
              style={{ cursor: 'pointer' }}
              onClick={() => setPreviewRotation(s.rotationFromSouthDeg)}
            >
              <title>
                آزیموت نمای اصلی {s.azimuthDeg}° | امتیاز: {sc}/100 | بار داغ تابستان: {s.summerOverheatedKwhM2} | آفتاب مفید زمستان: {s.winterBeneficialKwhM2}
              </title>
            </circle>
          );
        })}

        {(() => {
          const pBest = polar(bestAz, outerR + 6);
          return (
            <line
              x1={cx}
              y1={cy}
              x2={pBest.x}
              y2={pBest.y}
              stroke="#059669"
              strokeWidth="2"
              strokeDasharray="5 3"
            />
          );
        })()}

        <g transform={`translate(${cx}, ${cy}) rotate(${svgRotateDeg})`}>
          <rect
            x={-rectW / 2}
            y={-rectH / 2}
            width={rectW}
            height={rectH}
            rx={4}
            fill="#0f766e"
            fillOpacity="0.16"
            stroke="#0f766e"
            strokeWidth="2.5"
          />
          <line
            x1={-rectW / 2 + 6}
            y1={rectH / 2}
            x2={rectW / 2 - 6}
            y2={rectH / 2}
            stroke="#f59e0b"
            strokeWidth="5"
            strokeLinecap="round"
          />
          <line x1={0} y1={rectH / 2 + 2} x2={0} y2={rectH / 2 + 26} stroke="#d97706" strokeWidth="2.4" />
          <polygon points={`0,${rectH / 2 + 32} -5,${rectH / 2 + 22} 5,${rectH / 2 + 22}`} fill="#d97706" />
          <text x={0} y={4} textAnchor="middle" fontSize="11" fontWeight="800" fill="#134e4a">
            پلان فرم
          </text>
        </g>

        {[
          { deg: 0, text: 'N شمال' },
          { deg: 90, text: 'E شرق' },
          { deg: 180, text: 'S جنوب' },
          { deg: 270, text: 'W غرب' },
        ].map((c) => {
          const p = polar(c.deg, outerR + 22);
          return (
            <text key={c.deg} x={p.x} y={p.y + 4} textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#1c1b18">
              {c.text}
            </text>
          );
        })}
      </svg>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 10 }}>
        <div className="slider-field">
          <label>
            <span>زاویه آزمایشی چرخش فرم نسبت به جنوب:</span>
            <strong style={{ color: 'var(--primary)' }}>
              {previewRotation === 0
                ? '۰° (دقیقاً جنوب)'
                : previewRotation > 0
                ? `${previewRotation}° به شرق (آزیموت ${currentPoint.azimuthDeg}°)`
                : `${Math.abs(previewRotation)}° به غرب (آزیموت ${currentPoint.azimuthDeg}°)`}
            </strong>
          </label>
          <input
            type="range"
            min={-90}
            max={90}
            step={5}
            value={previewRotation}
            onChange={(e) => setPreviewRotation(Number(e.target.value))}
          />
        </div>

        <div className="slider-field">
          <label>
            <span>نسبت کشیدگی پلان (طول به عرض — Aspect Ratio):</span>
            <strong>1 : {aspectRatio.toFixed(1)}</strong>
          </label>
          <input
            type="range"
            min={1.0}
            max={2.6}
            step={0.1}
            value={aspectRatio}
            onChange={(e) => onAspectRatioChange(Number(e.target.value))}
          />
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 8,
            background: 'var(--surface-alt)',
            padding: '10px 12px',
            borderRadius: 10,
            textAlign: 'center',
          }}
        >
          <div>
            <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
              امتیاز ({mode === 'solar' ? 'خورشیدی' : 'خورشید+باد'})
            </div>
            <div
              style={{
                fontSize: '1.15rem',
                fontWeight: 800,
                color:
                  currentScore >= 85
                    ? 'var(--emerald)'
                    : currentScore >= 55
                    ? 'var(--amber)'
                    : 'var(--danger)',
              }}
            >
              {currentScore} / 100
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>بار داغ تابستان</div>
            <div style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--danger)' }}>
              {currentPoint.summerOverheatedKwhM2}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>جذب مفید زمستان</div>
            <div style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--amber)' }}>
              {currentPoint.winterBeneficialKwhM2}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => setPreviewRotation(bestRot)}
          >
            قفل روی زاویه بهینه ({bestAz}°)
          </button>
          {onApplyAzimuthToShading && (
            <button
              className="btn btn-outline"
              type="button"
              onClick={() => onApplyAzimuthToShading(currentPoint.azimuthDeg)}
            >
              محاسبه سایه‌بان برای همین زاویه ({currentPoint.azimuthDeg}°)
            </button>
          )}
        </div>

        <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', lineHeight: 1.7 }}>
          <strong style={{ color: 'var(--text)' }}>پیشنهاد نهایی ({mode === 'solar' ? 'خورشیدی' : 'ترکیبی خورشید و باد'}):</strong>{' '}
          {mode === 'solar' ? orientation.rotationSummaryFa : orientation.combinedRotationSummaryFa}.{' '}
          {orientation.windAlignmentNoteFa}
        </div>
      </div>
    </div>
  );
};
