import React, { useEffect, useState } from 'react';
import type {
  FacadeShadingProfile,
  ShadingCalculationOutput,
} from '../../shared/types.ts';

interface Props {
  sessionId: string;
  facadeProfiles: FacadeShadingProfile[];
  optimalFormAzimuth: number;
  initialAzimuth?: number;
  latitudeDeg: number;
}

const PRESET_FACADES = [
  { label: 'جنوب (180°)', az: 180 },
  { label: 'جنوب‌شرق (135°)', az: 135 },
  { label: 'جنوب‌غرب (225°)', az: 225 },
  { label: 'شرق (90°)', az: 90 },
  { label: 'غرب (270°)', az: 270 },
  { label: 'شمال (0°)', az: 0 },
];

export const ShadingStudio: React.FC<Props> = ({
  sessionId,
  facadeProfiles,
  optimalFormAzimuth,
  initialAzimuth,
  latitudeDeg,
}) => {
  const [azimuth, setAzimuth] = useState<number>(initialAzimuth ?? 180);
  const [windowHeightM, setWindowHeightM] = useState<number>(1.8);
  const [windowWidthM, setWindowWidthM] = useState<number>(2.0);
  const [headGapM, setHeadGapM] = useState<number>(0.2);
  const [useCustomDepth, setUseCustomDepth] = useState<boolean>(false);
  const [customDepthM, setCustomDepthM] = useState<number>(0.9);
  const [customFinM, setCustomFinM] = useState<number>(0);

  const [result, setResult] = useState<ShadingCalculationOutput | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (initialAzimuth !== undefined) {
      setAzimuth(initialAzimuth);
    }
  }, [initialAzimuth]);

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/shading/calculate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId,
            input: {
              facadeAzimuthDeg: azimuth,
              windowHeightM,
              windowWidthM,
              headGapM,
              overhangDepthM: useCustomDepth ? customDepthM : undefined,
              finDepthM: useCustomDepth ? customFinM : undefined,
            },
          }),
        });
        if (!res.ok) return;
        const data: ShadingCalculationOutput = await res.json();
        if (!cancelled) {
          setResult(data);
          if (!useCustomDepth) {
            setCustomDepthM(data.recommendedOverhangDepthM);
            setCustomFinM(data.isEastWestDominant ? data.recommendedFinDepthM : 0);
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [sessionId, azimuth, windowHeightM, windowWidthM, headGapM, useCustomDepth, customDepthM, customFinM]);

  const activeDepth = useCustomDepth
    ? customDepthM
    : result?.recommendedOverhangDepthM ?? 0.9;
  const activeFin = useCustomDepth
    ? customFinM
    : result?.isEastWestDominant
    ? result.recommendedFinDepthM
    : 0;
  const activeVsa = result?.actualVsaDeg ?? result?.optimalVsaDeg ?? 60;

  // Use TRUE facade-specific representative VSA angles (not hardcoded South noon!)
  const absLat = Math.abs(latitudeDeg);
  const summerVsa = result?.criticalSummerVsaDeg ?? Math.min(86, 90 - absLat + 23.45);
  const winterVsa = result?.criticalWinterVsaDeg ?? Math.max(10, 90 - absLat - 23.45);
  const summerHsa = result?.criticalSummerHsaDeg ?? 35;

  // Vertical Section SVG coordinates
  const scale = 68;
  const wallX = 152;
  const floorY = 265;
  const sillM = 0.85;
  const sillY = floorY - sillM * scale;
  const headY = sillY - windowHeightM * scale;
  const ovhY = headY - headGapM * scale;
  const ovhLenPx = Math.min(210, activeDepth * scale);
  const ovhTipX = wallX + ovhLenPx;

  const rayPoint = (altDeg: number, startX: number, startY: number, dist: number) => {
    const rad = (Math.max(5, Math.min(86, altDeg)) * Math.PI) / 180;
    return {
      x: startX + Math.cos(rad) * dist,
      y: startY - Math.sin(rad) * dist,
    };
  };

  const summerFrom = rayPoint(summerVsa, ovhTipX, ovhY, 125);
  const summerWallY = ovhY + ovhLenPx * Math.tan((Math.min(85, summerVsa) * Math.PI) / 180);

  const winterFrom = rayPoint(winterVsa, ovhTipX, ovhY, 145);
  const winterWallY = ovhY + ovhLenPx * Math.tan((Math.min(85, winterVsa) * Math.PI) / 180);
  const winterRoomEndX = Math.max(20, wallX - 108);
  const winterRoomEndY =
    winterWallY + (wallX - winterRoomEndX) * Math.tan((Math.min(85, winterVsa) * Math.PI) / 180);

  // Horizontal Plan View SVG (for side extensions + vertical fins/louvers!)
  const planScale = 58;
  const planWallY = 78;
  const planCenterX = 230;
  const winWPx = Math.min(240, windowWidthM * planScale);
  const winL = planCenterX - winWPx / 2;
  const winR = planCenterX + winWPx / 2;
  const finPx = Math.min(95, activeFin * planScale);
  const extPx = Math.min(55, (result?.recommendedSideExtensionM ?? 0.4) * planScale);
  const hsaRad = (Math.max(12, Math.min(72, Math.abs(summerHsa))) * Math.PI) / 180;
  const hsaDir = summerHsa >= 0 ? 1 : -1;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="grid-2">
        {/* Left: Controls & Calculated Metrics */}
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">ماشین‌حساب دقیق زاویه و طول سایه‌بان</h3>
              <p className="card-subtitle">
                ابعاد پنجره و جهت نما را وارد کنید تا عمق سایه‌بان افقی، تیغه عمودی و زاویه برش دقیق محاسبه شود
              </p>
            </div>
            {loading && <span className="badge badge-info">در حال محاسبه...</span>}
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
            <button
              type="button"
              className={`btn ${azimuth === optimalFormAzimuth ? 'btn-amber' : 'btn-outline'}`}
              style={{ padding: '5px 10px', fontSize: '0.78rem' }}
              onClick={() => setAzimuth(optimalFormAzimuth)}
            >
              نمای بهینه فرم ({optimalFormAzimuth}°)
            </button>
            {PRESET_FACADES.map((p) => (
              <button
                key={p.az}
                type="button"
                className={`btn ${azimuth === p.az ? 'btn-primary' : 'btn-outline'}`}
                style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                onClick={() => setAzimuth(p.az)}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="slider-field">
              <label>
                <span>آزیموت دقیق نما (۰° شمال، ۹۰° شرق، ۱۸۰° جنوب، ۲۷۰° غرب):</span>
                <strong>{azimuth}°</strong>
              </label>
              <input
                type="range"
                min={0}
                max={355}
                step={5}
                value={azimuth}
                onChange={(e) => setAzimuth(Number(e.target.value))}
              />
            </div>

            <div className="slider-field">
              <label>
                <span>ارتفاع شیشه پنجره (H):</span>
                <strong>
                  {windowHeightM.toFixed(2)} متر ({Math.round(windowHeightM * 100)} سانتی‌متر)
                </strong>
              </label>
              <input
                type="range"
                min={0.6}
                max={3.2}
                step={0.1}
                value={windowHeightM}
                onChange={(e) => setWindowHeightM(Number(e.target.value))}
              />
            </div>

            <div className="slider-field">
              <label>
                <span>عرض پنجره (W):</span>
                <strong>{windowWidthM.toFixed(2)} متر</strong>
              </label>
              <input
                type="range"
                min={0.6}
                max={4.5}
                step={0.1}
                value={windowWidthM}
                onChange={(e) => setWindowWidthM(Number(e.target.value))}
              />
            </div>

            <div className="slider-field">
              <label>
                <span>فاصله بالای پنجره تا زیر سایه‌بان (Head Gap):</span>
                <strong>{Math.round(headGapM * 100)} سانتی‌متر</strong>
              </label>
              <input
                type="range"
                min={0}
                max={0.6}
                step={0.05}
                value={headGapM}
                onChange={(e) => setHeadGapM(Number(e.target.value))}
              />
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: '0.84rem',
                fontWeight: 600,
                cursor: 'pointer',
                marginTop: 4,
              }}
            >
              <input
                type="checkbox"
                checked={useCustomDepth}
                onChange={(e) => setUseCustomDepth(e.target.checked)}
              />
              تست دستی عمق سایه‌بان و تیغه عمودی (مقایسه با حالت پیشنهادی)
            </label>

            {useCustomDepth && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 12,
                  padding: 12,
                  borderRadius: 10,
                  background: 'var(--surface-alt)',
                }}
              >
                <div className="slider-field">
                  <label>
                    <span>عمق سایه‌بان افقی:</span>
                    <strong>{Math.round(customDepthM * 100)} cm</strong>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={2.6}
                    step={0.05}
                    value={customDepthM}
                    onChange={(e) => setCustomDepthM(Number(e.target.value))}
                  />
                </div>
                <div className="slider-field">
                  <label>
                    <span>عمق تیغه عمودی (Fin):</span>
                    <strong>{Math.round(customFinM * 100)} cm</strong>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={1.8}
                    step={0.05}
                    value={customFinM}
                    onChange={(e) => setCustomFinM(Number(e.target.value))}
                  />
                </div>
              </div>
            )}
          </div>

          {result && (
            <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                <div className="kpi-card" style={{ background: 'var(--amber-light)', borderColor: '#fcd34d' }}>
                  <span className="kpi-label">عمق (طول) سایه‌بان افقی</span>
                  <span className="kpi-value" style={{ color: '#92400e' }}>
                    {Math.round(result.recommendedOverhangDepthM * 100)} cm
                  </span>
                  <span className="kpi-sub">
                    امتداد جانبی: +{Math.round(result.recommendedSideExtensionM * 100)} cm هر طرف
                  </span>
                </div>
                <div className="kpi-card" style={{ background: 'var(--primary-light)', borderColor: '#99f6e4' }}>
                  <span className="kpi-label">زاویه برش بهینه (VSA)</span>
                  <span className="kpi-value" style={{ color: 'var(--primary-dark)' }}>
                    {result.optimalVsaDeg}°
                  </span>
                  <span className="kpi-sub">زاویه فعلی: {result.actualVsaDeg}°</span>
                </div>
                <div className="kpi-card" style={{ background: 'var(--info-light)', borderColor: '#7dd3fc' }}>
                  <span className="kpi-label">عمق تیغه/لوور عمودی</span>
                  <span className="kpi-value" style={{ color: '#075985' }}>
                    {Math.round(result.recommendedFinDepthM * 100)} cm
                  </span>
                  <span className="kpi-sub">زاویه تیغه لوور: {result.recommendedLouverAngleDeg}°</span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div
                  style={{
                    padding: '10px 14px',
                    borderRadius: 10,
                    background: 'var(--emerald-light)',
                    color: '#065f46',
                    fontWeight: 700,
                    fontSize: '0.86rem',
                  }}
                >
                  مهار تابش داغ تابستان: {result.overheatedBlockedPct}% ({result.overheatedRadSavedKwhM2} kWh/m² صرفه‌جویی)
                </div>
                <div
                  style={{
                    padding: '10px 14px',
                    borderRadius: 10,
                    background: 'var(--amber-light)',
                    color: '#92400e',
                    fontWeight: 700,
                    fontSize: '0.86rem',
                  }}
                >
                  عبور آفتاب مفید زمستان: {result.winterAdmittedPct}%
                </div>
              </div>

              <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                <strong>نوع سایه‌بان پیشنهادی:</strong> {result.recommendedDeviceTypeFa}
              </div>
              {result.notesFa.map((note, idx) => (
                <div
                  key={idx}
                  style={{
                    fontSize: '0.82rem',
                    color: 'var(--text-muted)',
                    background: 'var(--surface-alt)',
                    padding: '8px 11px',
                    borderRadius: 8,
                  }}
                >
                  • {note}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: TRUE Facade-Specific Architectural Section + Horizontal Plan Diagram */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h3 className="card-title">مقطع عمودی و پلان افقی سایه‌بان (آزیموت {azimuth}°)</h3>
              <p className="card-subtitle">
                بر اساس زاویه واقعی تابش خورشید روی همین نما ({result?.criticalSummerHourLabelFa ?? 'ظهر تابستان'})
              </p>
            </div>
            <span className={`badge ${result?.isEastWestDominant ? 'badge-danger' : 'badge-emerald'}`}>
              {result?.isEastWestDominant ? 'بحرانی: نیاز به تیغه عمودی' : 'مناسب سایه‌بان افقی'}
            </span>
          </div>

          {/* 1. Vertical Architectural Cross-Section */}
          <svg
            viewBox="0 0 460 300"
            style={{
              width: '100%',
              height: 'auto',
              background: '#faf9f5',
              borderRadius: 12,
              border: '1px solid var(--border)',
            }}
          >
            <text x={446} y={18} textAnchor="end" fontSize="10.5" fontWeight="800" fill="#475569">
              مقطع عمودی (Section — VSA)
            </text>

            {/* Interior Floor */}
            <rect x={16} y={floorY} width={136} height={15} fill="#cbd5e1" />
            <line x1={16} y1={floorY} x2={445} y2={floorY} stroke="#64748b" strokeWidth="2" />
            <text x={72} y={floorY - 10} textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#475569">
              فضای داخلی
            </text>
            <text x={365} y={floorY - 10} textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#475569">
              فضای بیرونی (آزیموت {azimuth}°)
            </text>

            {/* Wall & Glass */}
            <rect x={wallX - 16} y={24} width={16} height={Math.max(10, headY - 24)} fill="#334155" />
            <rect x={wallX - 16} y={sillY} width={16} height={floorY - sillY} fill="#334155" />
            <rect
              x={wallX - 10}
              y={headY}
              width={8}
              height={Math.max(20, sillY - headY)}
              fill="#38bdf8"
              stroke="#0284c7"
              strokeWidth="1.5"
            />

            {/* Shadowed portion on glass at peak summer angle */}
            {summerWallY > headY && (
              <rect
                x={wallX - 2}
                y={headY}
                width={6}
                height={Math.max(0, Math.min(sillY, summerWallY) - headY)}
                fill="#0f766e"
                fillOpacity="0.48"
              />
            )}

            {/* Overhang */}
            <rect x={wallX - 2} y={ovhY - 8} width={Math.max(8, ovhLenPx)} height={9} rx={2} fill="#b45309" />

            {/* Overhang Depth Dimension */}
            <line x1={wallX} y1={ovhY - 21} x2={ovhTipX} y2={ovhY - 21} stroke="#92400e" strokeWidth="1.4" />
            <line x1={wallX} y1={ovhY - 26} x2={wallX} y2={ovhY - 16} stroke="#92400e" strokeWidth="1.4" />
            <line x1={ovhTipX} y1={ovhY - 26} x2={ovhTipX} y2={ovhY - 16} stroke="#92400e" strokeWidth="1.4" />
            <text x={(wallX + ovhTipX) / 2} y={ovhY - 27} textAnchor="middle" fontSize="10.5" fontWeight="800" fill="#92400e">
              D = {Math.round(activeDepth * 100)} cm
            </text>

            {/* Window Height Dimension */}
            <line x1={wallX - 28} y1={headY} x2={wallX - 28} y2={sillY} stroke="#0369a1" strokeWidth="1.3" />
            <text x={wallX - 34} y={(headY + sillY) / 2 + 4} textAnchor="end" fontSize="10" fontWeight="700" fill="#0369a1">
              H={windowHeightM.toFixed(1)}m
            </text>

            {/* Cutoff VSA Sightline */}
            <line x1={wallX} y1={sillY} x2={ovhTipX} y2={ovhY} stroke="#0f766e" strokeWidth="1.5" strokeDasharray="4 3" />
            <text x={wallX + 24} y={sillY - 8} fontSize="10.5" fontWeight="800" fill="#0f766e">
              Ω={activeVsa}°
            </text>

            {/* Facade-specific Summer Peak Ray */}
            <line x1={summerFrom.x} y1={summerFrom.y} x2={ovhTipX} y2={ovhY} stroke="#dc2626" strokeWidth="2.4" />
            <line
              x1={ovhTipX}
              y1={ovhY}
              x2={wallX}
              y2={Math.min(floorY, summerWallY)}
              stroke="#dc2626"
              strokeWidth="1.5"
              strokeDasharray="5 4"
            />
            <circle cx={summerFrom.x} cy={summerFrom.y} r={7.5} fill="#ef4444" />
            <text
              x={Math.min(448, summerFrom.x + 10)}
              y={Math.max(32, summerFrom.y + 4)}
              fontSize="10"
              fontWeight="700"
              fill="#b91c1c"
            >
              تابستان ({summerVsa}°)
            </text>

            {/* Facade-specific Winter Peak Ray */}
            <line x1={winterFrom.x} y1={winterFrom.y} x2={ovhTipX} y2={ovhY + 2} stroke="#d97706" strokeWidth="2.3" />
            <line
              x1={ovhTipX}
              y1={ovhY + 2}
              x2={winterRoomEndX}
              y2={Math.min(floorY, winterRoomEndY)}
              stroke="#f59e0b"
              strokeWidth="2.1"
            />
            <circle cx={winterFrom.x} cy={winterFrom.y} r={6.5} fill="#f59e0b" />
            <text
              x={Math.min(448, winterFrom.x - 10)}
              y={Math.max(46, winterFrom.y - 10)}
              textAnchor="end"
              fontSize="10"
              fontWeight="700"
              fill="#b45309"
            >
              زمستان ({winterVsa}°)
            </text>
          </svg>

          {/* 2. Horizontal Plan View (Vertical Fins & Overhang Side Extensions!) */}
          <svg
            viewBox="0 0 460 195"
            style={{
              width: '100%',
              height: 'auto',
              background: '#faf9f5',
              borderRadius: 12,
              border: '1px solid var(--border)',
            }}
          >
            <text x={446} y={18} textAnchor="end" fontSize="10.5" fontWeight="800" fill="#475569">
              پلان افقی پنجره، امتداد جانبی و تیغه عمودی (Plan — HSA)
            </text>

            {/* Wall Left & Right of Window */}
            <rect x={24} y={planWallY - 14} width={Math.max(10, winL - 24)} height={14} fill="#334155" />
            <rect x={winR} y={planWallY - 14} width={Math.max(10, 436 - winR)} height={14} fill="#334155" />

            {/* Window Glass in Plan */}
            <rect x={winL} y={planWallY - 10} width={winWPx} height={7} fill="#38bdf8" stroke="#0284c7" strokeWidth="1.3" />
            <text x={planCenterX} y={planWallY - 22} textAnchor="middle" fontSize="10" fontWeight="700" fill="#0369a1">
              فضای داخلی — عرض پنجره W = {windowWidthM.toFixed(1)}m
            </text>

            {/* Overhang Dashed Footprint with Side Extensions */}
            <rect
              x={Math.max(20, winL - extPx)}
              y={planWallY}
              width={Math.min(420, winWPx + extPx * 2)}
              height={Math.min(82, activeDepth * planScale * 0.7)}
              fill="#f59e0b"
              fillOpacity="0.12"
              stroke="#b45309"
              strokeWidth="1.4"
              strokeDasharray="5 3"
            />
            <text
              x={Math.max(24, winL - extPx) + 6}
              y={planWallY + Math.min(82, activeDepth * planScale * 0.7) - 5}
              fontSize="9.5"
              fontWeight="700"
              fill="#92400e"
            >
              امتداد جانبی سایه‌بان (+{Math.round((result?.recommendedSideExtensionM ?? 0.4) * 100)}cm)
            </text>

            {/* Vertical Fins / Louvers on both sides + intermediate if wide */}
            {finPx > 3 && (
              <>
                <rect x={winL - 4} y={planWallY} width={6} height={finPx} rx={1.5} fill="#0284c7" />
                <rect x={winR - 2} y={planWallY} width={6} height={finPx} rx={1.5} fill="#0284c7" />
                {winWPx > 110 && (
                  <rect x={planCenterX - 3} y={planWallY} width={6} height={finPx} rx={1.5} fill="#0284c7" />
                )}
                <text x={winR + 12} y={planWallY + finPx / 2 + 4} fontSize="10" fontWeight="800" fill="#075985">
                  تیغه عمودی F={Math.round(activeFin * 100)}cm
                </text>
              </>
            )}

            {/* Incoming Oblique Horizontal Sun Rays (HSA) */}
            {[-0.4, 0, 0.4].map((offset, idx) => {
              const targetX = planCenterX + offset * winWPx;
              const rayLen = 82;
              const startX = targetX + hsaDir * Math.sin(hsaRad) * rayLen;
              const startY = planWallY + Math.cos(hsaRad) * rayLen;
              return (
                <line
                  key={idx}
                  x1={startX}
                  y1={startY}
                  x2={targetX}
                  y2={planWallY + (finPx > 3 ? Math.min(finPx * 0.65, 35) : 4)}
                  stroke="#dc2626"
                  strokeWidth="1.8"
                  strokeDasharray="4 3"
                />
              );
            })}

            <text x={planCenterX} y={185} textAnchor="middle" fontSize="10" fill="#64748b">
              زاویه افقی تابش بحرانی (HSA ≈ {Math.abs(summerHsa).toFixed(0)}°) —{' '}
              {finPx > 3 ? 'تیغه‌های عمودی مانع نفوذ تابش مایل می‌شوند' : 'برای نمای شرقی/غربی عمق تیغه عمودی را فعال کنید'}
            </text>
          </svg>
        </div>
      </div>

      {/* 8-Facade Comparison Matrix */}
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">جدول مقایسه سایه‌بان و نسبت پنجره (WWR) برای ۸ جهت اصلی ساختمان</h3>
            <p className="card-subtitle">
              روی هر ردیف کلیک کنید تا هندسه سایه‌بان آن نما در ماشین‌حساب بالا بارگذاری شود
            </p>
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>جهت نما</th>
                <th>ساعات آفتاب داغ</th>
                <th>تابش داغ (kWh/m²)</th>
                <th>تابش مفید زمستان</th>
                <th>زاویه برش بهینه (VSA)</th>
                <th>نسبت عمق/ارتفاع (D/H)</th>
                <th>مهار تابش داغ</th>
                <th>WWR پیشنهادی</th>
                <th>نوع سایه‌بان پیشنهادی</th>
              </tr>
            </thead>
            <tbody>
              {facadeProfiles.map((f) => (
                <tr
                  key={f.key}
                  onClick={() => setAzimuth(f.azimuthDeg)}
                  style={{
                    cursor: 'pointer',
                    background: azimuth === f.azimuthDeg ? 'var(--primary-light)' : undefined,
                  }}
                >
                  <td style={{ fontWeight: 700 }}>{f.labelFa}</td>
                  <td>{f.overheatedSunHours} ساعت</td>
                  <td style={{ color: 'var(--danger)', fontWeight: 700 }}>{f.overheatedRadKwhM2}</td>
                  <td style={{ color: 'var(--amber)', fontWeight: 700 }}>{f.underheatedRadKwhM2}</td>
                  <td>
                    <span className="badge badge-info">{f.optimalVsaDeg}°</span>
                  </td>
                  <td style={{ fontWeight: 700 }}>{f.recommendedOverhangDepthRatio}</td>
                  <td>
                    <span className="badge badge-emerald">{f.overheatedBlockedPct}%</span>
                  </td>
                  <td>
                    {f.recommendedWwrPct[0]}%–{f.recommendedWwrPct[1]}%
                  </td>
                  <td style={{ fontSize: '0.8rem' }}>{f.recommendedDeviceFa}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
