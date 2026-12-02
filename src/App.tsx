import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Compass,
  Download,
  FileCode2,
  FileText,
  Layers,
  Loader2,
  MapPin,
  Printer,
  Search,
  Sparkles,
  Sun,
  Thermometer,
  Upload,
  Wind,
} from 'lucide-react';
import type {
  ClimateAnalysisResult,
  ComfortModelId,
  StationSearchResult,
  StrategyId,
} from '../shared/types.ts';
import { evaluateSelectedStrategies } from '../shared/climateEngine.ts';
import { PsychrometricChart } from './components/PsychrometricChart.tsx';
import { MonthlyCharts } from './components/MonthlyCharts.tsx';
import { WindWheel } from './components/WindWheel.tsx';
import { OrientationStudio } from './components/OrientationStudio.tsx';
import { ShadingStudio } from './components/ShadingStudio.tsx';
import { downloadStandaloneHtmlReport } from './utils/exportReport.ts';

type TabKey = 'summary' | 'psychrometric' | 'orientation' | 'shading' | 'guidelines';

const QUICK_CITIES = [
  'تهران',
  'یزد',
  'اصفهان',
  'شیراز',
  'تبریز',
  'رشت',
  'بندرعباس',
  'مشهد',
  'اهواز',
  'Dubai',
  'Istanbul',
  'London',
];

export default function App() {
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<StationSearchResult[]>([]);
  const [catalogSize, setCatalogSize] = useState<number>(0);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [searching, setSearching] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [sessionId, setSessionId] = useState<string>('');
  const [analysis, setAnalysis] = useState<ClimateAnalysisResult | null>(null);

  const [comfortModel, setComfortModel] = useState<ComfortModelId>('california_2013');
  const [aspectRatio, setAspectRatio] = useState<number>(1.6);
  const [activeTab, setActiveTab] = useState<TabKey>('summary');
  const [shadingTargetAzimuth, setShadingTargetAzimuth] = useState<number | undefined>(undefined);
  const [activeStrategies, setActiveStrategies] = useState<Set<StrategyId>>(
    () => new Set(['comfort'])
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);

  // Sync Best Set selection whenever a new city/model is analyzed
  useEffect(() => {
    if (analysis?.bestSetStrategyIds) {
      setActiveStrategies(new Set(analysis.bestSetStrategyIds));
    }
  }, [analysis]);

  // Live Climate Consultant 6.0 recalculation whenever user checks/unchecks ANY strategy!
  const liveEval = useMemo(() => {
    if (!analysis?.hourlyMasks?.length) return null;
    return evaluateSelectedStrategies(analysis.hourlyMasks, activeStrategies);
  }, [analysis, activeStrategies]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  useEffect(() => {
    void quickSearchAndSelect('تهران');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!dropdownOpen) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/stations/search?q=${encodeURIComponent(query)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) {
          setSearchResults(data.results || []);
          setCatalogSize(data.onlineCatalogSize || 0);
        }
      } catch {
        // ignore
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, dropdownOpen]);

  async function selectStation(st: StationSearchResult) {
    setDropdownOpen(false);
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/analyze/station', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stationId: st.id,
          epwUrl: st.epwUrl,
          cityFa: st.nameFa ? st.nameFa.split('—')[0].split('(')[0].trim() : undefined,
          comfortModel,
          aspectRatio,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'خطا در تحلیل فایل EPW');
      setSessionId(data.sessionId);
      setAnalysis(data.analysis);
      setQuery(st.nameFa ? st.nameFa.split('—')[0].trim() : st.name);
    } catch (err: any) {
      setErrorMsg(err?.message || 'خطا در بارگذاری داده‌های اقلیمی');
    } finally {
      setLoading(false);
    }
  }

  async function quickSearchAndSelect(cityName: string) {
    setQuery(cityName);
    setDropdownOpen(false);
    setLoading(true);
    setErrorMsg(null);
    try {
      const sRes = await fetch(`/api/stations/search?q=${encodeURIComponent(cityName)}`);
      const sData = await sRes.json();
      setCatalogSize(sData.onlineCatalogSize || 0);
      const list: StationSearchResult[] = sData.results || [];
      if (list.length === 0) {
        throw new Error(`ایستگاه هواشناسی برای «${cityName}» یافت نشد.`);
      }
      let lastError = '';
      for (const candidate of list.slice(0, 3)) {
        const aRes = await fetch('/api/analyze/station', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            stationId: candidate.id,
            epwUrl: candidate.epwUrl,
            cityFa: cityName,
            comfortModel,
            aspectRatio,
          }),
        });
        const aData = await aRes.json();
        if (aRes.ok) {
          setSessionId(aData.sessionId);
          setAnalysis(aData.analysis);
          return;
        }
        lastError = aData.error || 'خطا در دانلود فایل EPW';
      }
      throw new Error(lastError);
    } catch (err: any) {
      setErrorMsg(err?.message || 'خطا در جستجو و تحلیل شهر');
    } finally {
      setLoading(false);
    }
  }

  async function recomputeCurrent(newModel: ComfortModelId, newAspect: number) {
    setComfortModel(newModel);
    setAspectRatio(newAspect);
    if (!sessionId) return;
    try {
      const res = await fetch('/api/analyze/recompute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          comfortModel: newModel,
          aspectRatio: newAspect,
        }),
      });
      if (!res.ok) return;
      const data = await res.json();
      setAnalysis(data.analysis);
    } catch {
      // ignore
    }
  }

  async function handleFileUpload(file: File) {
    setLoading(true);
    setErrorMsg(null);
    try {
      const arrayBuf = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      let binary = '';
      const chunkSize = 0x8000;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
      }
      const contentBase64 = btoa(binary);

      const res = await fetch('/api/analyze/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          contentBase64,
          comfortModel,
          aspectRatio,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'خطا در خواندن فایل EPW');
      setSessionId(data.sessionId);
      setAnalysis(data.analysis);
      setQuery(data.analysis.location.city);
    } catch (err: any) {
      setErrorMsg(err?.message || 'خطا در آپلود فایل');
    } finally {
      setLoading(false);
    }
  }

  function toggleStrategy(id: StrategyId) {
    setActiveStrategies((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const originBadge = () => {
    const o = analysis?.location.dataOrigin;
    if (o === 'live-epw') return <span className="badge badge-emerald">فایل EPW رسمی آنلاین</span>;
    if (o === 'uploaded-epw') return <span className="badge badge-info">فایل EPW آپلودشده</span>;
    return <span className="badge badge-amber">داده مرجع آفلاین (WMO)</span>;
  };

  const passivePct = liveEval?.passiveUnionPct ?? analysis?.summary.passiveAchievablePercent ?? 0;
  const activePct = liveEval?.activeRequiredPct ?? analysis?.summary.activeRequiredPercent ?? 0;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-row">
            <div className="brand-title">
              <div className="brand-icon">
                <Sun size={22} color="#fbbf24" />
              </div>
              <div>
                <h1>اقلیم‌یار معماری — تحلیلگر هوشمند EPW و موتور Climate Consultant 6.0</h1>
                <p>
                  جستجوی خودکار فایل EPW شهرهای ایران و جهان، تحلیل سایکرومتریک گیوونی و پیشنهاد دقیق چرخش فرم و سایه‌بان
                </p>
              </div>
            </div>

            <div className="topbar-actions">
              {sessionId && (
                <a
                  href={`/api/epw/${sessionId}/download`}
                  className="btn btn-glass"
                  title="دانلود فایل استاندارد .epw (قابل باز کردن در Climate Consultant 6.0 و Ladybug)"
                >
                  <Download size={16} />
                  دانلود .epw
                </a>
              )}
              {analysis && (
                <button
                  type="button"
                  className="btn btn-glass"
                  title="دانلود فایل گزارش HTML مستقل جهت ارسال در تلگرام، ایمیل یا ارائه دانشگاهی"
                  onClick={() => downloadStandaloneHtmlReport(analysis, activeStrategies)}
                >
                  <FileCode2 size={16} />
                  خروجی گزارش HTML
                </button>
              )}
              <button
                type="button"
                className="btn btn-amber"
                onClick={() => window.print()}
                disabled={!analysis}
              >
                <Printer size={16} />
                چاپ / PDF
              </button>
            </div>
          </div>

          <div className="search-panel">
            <div className="search-box-wrap" ref={searchWrapRef}>
              <Search size={18} className="search-icon" />
              <input
                type="text"
                className="search-input"
                placeholder="نام هر شهری در ایران یا جهان را به فارسی یا انگلیسی بنویسید (مثلاً: یزد، شیراز، تبریز، رشت، London)..."
                value={query}
                onFocus={() => setDropdownOpen(true)}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setDropdownOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && query.trim()) {
                    void quickSearchAndSelect(query.trim());
                  }
                }}
              />

              {dropdownOpen && (
                <div className="search-dropdown">
                  <div
                    style={{
                      padding: '8px 14px',
                      background: 'var(--surface-alt)',
                      fontSize: '0.76rem',
                      color: 'var(--text-muted)',
                      display: 'flex',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span>
                      {searching
                        ? 'در حال جستجوی ایستگاه‌های هواشناسی EPW...'
                        : `نتایج ایستگاه‌های EPW (${searchResults.length} مورد)`}
                    </span>
                    <span>
                      {catalogSize > 0
                        ? `بانک آنلاین متصل (${catalogSize.toLocaleString('fa-IR')} ایستگاه)`
                        : 'حالت آفلاین / جستجوی محلی'}
                    </span>
                  </div>
                  {searchResults.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      className="station-option"
                      onClick={() => void selectStation(st)}
                    >
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                          {st.nameFa || st.name}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {st.name} • عرض {st.latitude.toFixed(2)}°، طول {st.longitude.toFixed(2)}°
                          {st.distanceKm !== undefined ? ` • فاصله ${st.distanceKm} کیلومتر` : ''}
                        </div>
                      </div>
                      <span
                        className={`badge ${
                          st.source === 'Offline-Reference'
                            ? 'badge-amber'
                            : st.source === 'OneBuilding'
                            ? 'badge-emerald'
                            : 'badge-info'
                        }`}
                      >
                        {st.source === 'OpenMeteo-ERA5'
                          ? 'ERA5 ساعتی'
                          : st.source === 'OneBuilding'
                          ? 'OneBuilding'
                          : st.source === 'DOE-EnergyPlus'
                          ? 'EnergyPlus'
                          : 'مرجع آفلاین'}
                      </span>
                    </button>
                  ))}
                  {!searching && searchResults.length === 0 && (
                    <div style={{ padding: 14, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                      نتیجه‌ای یافت نشد — کلید Enter را بزنید یا فایل .epw خود را آپلود کنید.
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              className="btn btn-amber"
              onClick={() => query.trim() && void quickSearchAndSelect(query.trim())}
            >
              <Search size={16} />
              یافتن و تحلیل EPW
            </button>

            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".epw,.zip"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFileUpload(file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                className="btn btn-glass"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={16} />
                آپلود دستی EPW / ZIP
              </button>
            </div>
          </div>

          <div className="quick-cities">
            <span style={{ fontSize: '0.76rem', opacity: 0.8, marginLeft: 4 }}>دسترسی سریع:</span>
            {QUICK_CITIES.map((city) => (
              <button
                key={city}
                type="button"
                className="quick-chip"
                onClick={() => void quickSearchAndSelect(city)}
              >
                {city}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="main-container">
        {errorMsg && (
          <div
            style={{
              background: 'var(--danger-light)',
              border: '1px solid #fca5a5',
              color: '#991b1b',
              padding: '12px 16px',
              borderRadius: 12,
              marginBottom: 16,
              fontWeight: 600,
              fontSize: '0.88rem',
            }}
          >
            {errorMsg}
          </div>
        )}

        {loading && (
          <div className="loading-banner" style={{ marginBottom: 18 }}>
            <Loader2 size={22} className="spin" />
            در حال دریافت فایل EPW و اجرای محاسبات ۸٬۷۶۰ ساعته Climate Consultant 6.0...
          </div>
        )}

        {analysis && !loading && (
          <>
            {/* Transparency Warning Banner when using Offline Reference Data */}
            {analysis.location.dataOrigin === 'offline-reference' && (
              <div
                style={{
                  background: '#fffbeb',
                  border: '1px solid #fcd34d',
                  borderRight: '4px solid #d97706',
                  color: '#92400e',
                  padding: '10px 16px',
                  borderRadius: 12,
                  marginBottom: 14,
                  fontSize: '0.84rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <AlertTriangle size={18} style={{ flexShrink: 0 }} />
                <span>
                  <strong>توجه شفافیت داده:</strong> در حال حاضر تحلیل روی «داده مرجع آفلاین WMO» اجرا شده است (احتمالاً اینترنت قطع بوده یا ایستگاه آنلاین انتخاب نشده). برای دقت ۱۰۰٪ مهندسی، هنگام اتصال به اینترنت روی گزینه <strong>OneBuilding / EnergyPlus / ERA5</strong> در جستجو کلیک کنید یا فایل <code>.epw</code> خود را آپلود نمایید.
                </span>
              </div>
            )}

            <section className="city-banner">
              <div className="city-meta">
                <h2>
                  <MapPin size={20} color="var(--primary)" />
                  {analysis.location.cityFa || analysis.location.city}
                  {analysis.location.cityFa &&
                    analysis.location.cityFa !== analysis.location.city && (
                      <span style={{ fontSize: '0.9rem', fontWeight: 500, color: 'var(--text-muted)' }}>
                        ({analysis.location.city})
                      </span>
                    )}
                  {originBadge()}
                  <span className="badge badge-neutral">{analysis.summary.iranClimateZoneFa}</span>
                </h2>
                <div className="city-coords">
                  <span>عرض جغرافیایی: {analysis.location.latitude.toFixed(2)}°</span>
                  <span>طول جغرافیایی: {analysis.location.longitude.toFixed(2)}°</span>
                  <span>ارتفاع از سطح دریا: {Math.round(analysis.location.elevation)} متر</span>
                  <span>طبقه‌بندی کوپن: {analysis.summary.koppenNameFa}</span>
                  <span>منبع داده: {analysis.location.source}</span>
                </div>
              </div>

              <div className="controls-inline no-print">
                <label style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                  مدل آسایش حرارتی:
                </label>
                <select
                  className="select-control"
                  value={comfortModel}
                  onChange={(e) =>
                    void recomputeCurrent(e.target.value as ComfortModelId, aspectRatio)
                  }
                >
                  <option value="california_2013">California Energy Code (پیش‌فرض CC 6.0)</option>
                  <option value="ashrae55_2004">ASHRAE Standard 55 (2004 PMV — ET*)</option>
                  <option value="adaptive_55_2010">ASHRAE 55 Adaptive (تهویه طبیعی)</option>
                </select>
              </div>
            </section>

            <nav className="tabs-bar no-print">
              <button
                type="button"
                className={`tab-btn ${activeTab === 'summary' ? 'active' : ''}`}
                onClick={() => setActiveTab('summary')}
              >
                <Thermometer size={17} />
                خلاصه اقلیمی و نمودارهای ماهانه
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === 'psychrometric' ? 'active' : ''}`}
                onClick={() => setActiveTab('psychrometric')}
              >
                <Layers size={17} />
                سایکرومتریک و ۱۶ راهبرد (CC 6.0)
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === 'orientation' ? 'active' : ''}`}
                onClick={() => setActiveTab('orientation')}
              >
                <Compass size={17} />
                چرخش بهینه فرم و گلباد
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === 'shading' ? 'active' : ''}`}
                onClick={() => setActiveTab('shading')}
              >
                <Sun size={17} />
                زاویه و طول سایه‌بان (ماشین‌حساب)
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === 'guidelines' ? 'active' : ''}`}
                onClick={() => setActiveTab('guidelines')}
              >
                <FileText size={17} />
                پیشنهادهای جامع طراحی اقلیمی
              </button>
            </nav>

            {(activeTab === 'summary' || activeTab === 'guidelines') && (
              <div className="exec-box">
                <strong style={{ color: 'var(--primary-dark)' }}>خلاصه مدیریتی و اقلیمی: </strong>
                {analysis.executiveSummaryFa}
              </div>
            )}

            {activeTab === 'summary' && (
              <>
                <div className="kpi-grid">
                  <div className="kpi-card">
                    <span className="kpi-label">دمای میانگین (بازه سالانه)</span>
                    <span className="kpi-value">{analysis.summary.annualMeanTempC}°C</span>
                    <span className="kpi-sub">
                      از {analysis.summary.annualMinTempC}° تا {analysis.summary.annualMaxTempC}°
                    </span>
                  </div>
                  <div className="kpi-card" style={{ borderColor: '#6ee7b7', background: '#f0fdf4' }}>
                    <span className="kpi-label">آسایش با بسته غیرفعال</span>
                    <span className="kpi-value" style={{ color: 'var(--emerald)' }}>
                      {passivePct}%
                    </span>
                    <span className="kpi-sub">
                      آسایش طبیعی: {analysis.summary.comfortPercent}% | مکانیکی: {activePct}%
                    </span>
                  </div>
                  <div className="kpi-card" style={{ borderColor: '#fcd34d', background: '#fffbeb' }}>
                    <span className="kpi-label">چرخش بهینه فرم</span>
                    <span className="kpi-value" style={{ color: '#92400e', fontSize: '1.16rem' }}>
                      آزیموت {analysis.orientation.bestMainFacadeAzimuthDeg}°
                    </span>
                    <span className="kpi-sub">
                      {analysis.orientation.bestRotationFromSouthDeg === 0
                        ? 'دقیقاً رو به جنوب'
                        : `${Math.abs(analysis.orientation.bestRotationFromSouthDeg)}° به ${
                            analysis.orientation.bestRotationFromSouthDeg > 0 ? 'شرق' : 'غرب'
                          } از جنوب`}
                    </span>
                  </div>
                  <div className="kpi-card">
                    <span className="kpi-label">نوسان دمای شبانه‌روزی</span>
                    <span className="kpi-value">{analysis.summary.meanDiurnalSwingC}°C</span>
                    <span className="kpi-sub">میانگین رطوبت نسبی: {analysis.summary.annualMeanRH}%</span>
                  </div>
                  <div className="kpi-card">
                    <span className="kpi-label">درجه-روز گرمایش / سرمایش</span>
                    <span className="kpi-value" style={{ fontSize: '1.12rem' }}>
                      {analysis.summary.hdd18} / {analysis.summary.cdd18}
                    </span>
                    <span className="kpi-sub">
                      HDD18 / CDD18 (ساعات یخبندان: {analysis.summary.frostHours})
                    </span>
                  </div>
                  <div className="kpi-card">
                    <span className="kpi-label">تابش سالانه و باد غالب</span>
                    <span className="kpi-value" style={{ fontSize: '1.15rem' }}>
                      {analysis.summary.annualGhiKwhM2} kWh/m²
                    </span>
                    <span className="kpi-sub">
                      باد غالب: {analysis.summary.dominantPrevailingWindFa} ({analysis.summary.meanWindSpeedMs} m/s)
                    </span>
                  </div>
                </div>

                <MonthlyCharts
                  monthly={analysis.monthly}
                  comfortRangeC={analysis.summary.comfortRangeC}
                />

                <div className="grid-2" style={{ marginTop: 18 }}>
                  <div className="card">
                    <div className="card-header">
                      <div>
                        <h3 className="card-title">موثرترین راهبردهای اقلیمی (Climate Consultant 6.0)</h3>
                        <p className="card-subtitle">سهم هر راهبرد از ۸٬۷۶۰ ساعت سال</p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-outline no-print"
                        style={{ fontSize: '0.78rem', padding: '5px 10px' }}
                        onClick={() => setActiveTab('psychrometric')}
                      >
                        تنظیم تیک راهبردها روی سایکرومتریک
                      </button>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                      {[...analysis.strategies]
                        .sort((a, b) => b.percent - a.percent)
                        .slice(0, 7)
                        .map((s) => (
                          <div key={s.id} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                fontSize: '0.84rem',
                                fontWeight: 600,
                              }}
                            >
                              <span>
                                {s.number}. {s.nameFa}
                              </span>
                              <span>
                                {s.percent}% ({s.hours} ساعت)
                              </span>
                            </div>
                            <div
                              style={{
                                height: 8,
                                background: 'var(--surface-alt)',
                                borderRadius: 99,
                                overflow: 'hidden',
                              }}
                            >
                              <div
                                style={{
                                  width: `${Math.min(100, s.percent)}%`,
                                  height: '100%',
                                  background: s.color,
                                  borderRadius: 99,
                                }}
                              />
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>

                  <div className="card">
                    <div className="card-header">
                      <div>
                        <h3 className="card-title">چکیده سریع طراحی فرم و سایه‌بان</h3>
                        <p className="card-subtitle">پارامترهای کلیدی برای شروع کانسپت معماری</p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary no-print"
                        style={{ fontSize: '0.78rem', padding: '5px 10px' }}
                        onClick={() => setActiveTab('shading')}
                      >
                        باز کردن ماشین‌حساب سایه‌بان
                      </button>
                    </div>
                    {(() => {
                      const south = analysis.facadeShading.find((f) => f.key === 'S')!;
                      const west = analysis.facadeShading.find((f) => f.key === 'W')!;
                      const east = analysis.facadeShading.find((f) => f.key === 'E')!;
                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.86rem' }}>
                          <div style={{ padding: 11, borderRadius: 10, background: 'var(--surface-alt)' }}>
                            <strong>۱. چرخش بهینه پلان:</strong> {analysis.orientation.rotationSummaryFa} (کاهش{' '}
                            <strong>{analysis.orientation.solarLoadReductionPct}%</strong> بار تابش ناخواسته تابستان).
                          </div>
                          <div style={{ padding: 11, borderRadius: 10, background: 'var(--amber-light)' }}>
                            <strong>۲. سایه‌بان نمای جنوبی:</strong> زاویه برش بهینه{' '}
                            <strong>{south.optimalVsaDeg}°</strong> — نسبت عمق به ارتفاع پنجره{' '}
                            <strong>{south.recommendedOverhangDepthRatio}</strong> (برای پنجره ۱.۸ متری: عمق{' '}
                            <strong>{Math.round(180 * south.recommendedOverhangDepthRatio)} سانتی‌متر</strong>).
                          </div>
                          <div style={{ padding: 11, borderRadius: 10, background: 'var(--danger-light)' }}>
                            <strong>۳. کنترل نماهای غربی و شرقی:</strong> غرب ({west.overheatedRadKwhM2} kWh/m² تابش داغ) و شرق ({east.overheatedRadKwhM2} kWh/m²) نیازمند{' '}
                            <strong>لوور عمودی متحرک یا سایه‌بان جعبه‌ای</strong> و محدود کردن WWR به{' '}
                            <strong>
                              {west.recommendedWwrPct[0]}–{west.recommendedWwrPct[1]}%
                            </strong>{' '}
                            هستند.
                          </div>
                          <div style={{ padding: 11, borderRadius: 10, background: 'var(--primary-light)' }}>
                            <strong>۴. محور تهویه و بادشکن:</strong> بازشوی ورودی کوران در جبهه باد خنک{' '}
                            <strong>«{analysis.summary.summerCoolingWindFa}»</strong> و محافظت در برابر باد سرد زمستانی از{' '}
                            <strong>«{analysis.summary.winterColdWindFa}»</strong>.
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </>
            )}

            {/* Tab 2: Psychrometric Chart & Live Recalculating 16 Strategies */}
            {activeTab === 'psychrometric' && (
              <div className="grid-psychro">
                <div className="card">
                  <div className="card-header">
                    <div>
                      <h3 className="card-title">نمودار سایکرومتریک گیوونی–میلن (Climate Consultant 6.0)</h3>
                      <p className="card-subtitle">
                        با روشن/خاموش کردن هر راهبرد در سمت چپ، درصد کل آسایش غیرفعال و نیاز مکانیکی به‌صورت زنده بازمحاسبه می‌شود
                      </p>
                    </div>
                  </div>

                  {/* Live Recalculated Climate Consultant Summary Strip */}
                  {liveEval && (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(4, 1fr)',
                        gap: 8,
                        marginBottom: 14,
                        background: 'var(--surface-alt)',
                        padding: 10,
                        borderRadius: 10,
                        textAlign: 'center',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>آسایش + راهبردهای تیک‌خورده</div>
                        <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--emerald)' }}>
                          {liveEval.passiveUnionPct}%
                        </div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-soft)' }}>
                          {liveEval.passiveUnionHours} ساعت
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>سرمایش مکانیکی باقیمانده</div>
                        <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--danger)' }}>
                          {liveEval.remainingMechCoolPct}%
                        </div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-soft)' }}>
                          {liveEval.remainingMechCoolHours} ساعت
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>گرمایش مکانیکی باقیمانده</div>
                        <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--info)' }}>
                          {liveEval.remainingMechHeatPct}%
                        </div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-soft)' }}>
                          {liveEval.remainingMechHeatHours} ساعت
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>رطوبت‌زدایی / رطوبت‌زنی</div>
                        <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#0369a1' }}>
                          {liveEval.remainingHumidDehumidPct}%
                        </div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-soft)' }}>
                          {liveEval.remainingHumidDehumidHours} ساعت
                        </div>
                      </div>
                    </div>
                  )}

                  <PsychrometricChart
                    hourlySamples={analysis.hourlySamples}
                    strategies={analysis.strategies}
                    elevationM={analysis.location.elevation}
                    activeStrategyIds={activeStrategies}
                    onToggleStrategy={toggleStrategy}
                  />
                </div>

                <div className="card">
                  <div className="card-header">
                    <div>
                      <h3 className="card-title">راهبردهای ۱۶گانه Climate Consultant</h3>
                      <p className="card-subtitle">تیک بزنید تا اثر واقعی آن بر سرمایش/گرمایش مکانیکی را ببینید</p>
                    </div>
                    <div style={{ display: 'flex', gap: 5 }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ fontSize: '0.72rem', padding: '4px 9px' }}
                        onClick={() => setActiveStrategies(new Set(analysis.bestSetStrategyIds))}
                      >
                        <Sparkles size={13} />
                        بسته بهینه
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ fontSize: '0.72rem', padding: '4px 9px' }}
                        onClick={() =>
                          setActiveStrategies(
                            activeStrategies.size > 10
                              ? new Set(['comfort'])
                              : new Set(analysis.strategies.map((s) => s.id))
                          )
                        }
                      >
                        {activeStrategies.size > 10 ? 'فقط آسایش' : 'همه'}
                      </button>
                    </div>
                  </div>

                  <div className="strategy-list">
                    {analysis.strategies.map((s) => {
                      const isSel = activeStrategies.has(s.id);
                      const displayPct =
                        s.id === 'mechanical_cooling' && liveEval
                          ? liveEval.remainingMechCoolPct
                          : s.id === 'mechanical_heating' && liveEval
                          ? liveEval.remainingMechHeatPct
                          : s.percent;
                      const displayHours =
                        s.id === 'mechanical_cooling' && liveEval
                          ? liveEval.remainingMechCoolHours
                          : s.id === 'mechanical_heating' && liveEval
                          ? liveEval.remainingMechHeatHours
                          : s.hours;
                      return (
                        <div
                          key={s.id}
                          className={`strategy-row ${isSel ? 'selected' : ''}`}
                          onClick={() => toggleStrategy(s.id)}
                          title={`${s.descriptionFa}\nپیشنهاد: ${s.designTipFa}`}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <input
                              type="checkbox"
                              checked={isSel}
                              onChange={() => {}}
                              style={{ accentColor: s.color, cursor: 'pointer' }}
                            />
                            <span className="strategy-swatch" style={{ background: s.color }} />
                            <div>
                              <div style={{ fontWeight: 700, fontSize: '0.82rem' }}>
                                {s.number}. {s.nameFa}
                              </div>
                              <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>
                                {s.nameEn}
                              </div>
                            </div>
                          </div>
                          <div style={{ textAlign: 'left', flexShrink: 0 }}>
                            <div style={{ fontWeight: 800, fontSize: '0.85rem' }}>{displayPct}%</div>
                            <div style={{ fontSize: '0.7rem', color: 'var(--text-soft)' }}>
                              {displayHours}h
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'orientation' && (
              <div className="grid-2">
                <OrientationStudio
                  orientation={analysis.orientation}
                  aspectRatio={aspectRatio}
                  onAspectRatioChange={(r) => void recomputeCurrent(comfortModel, r)}
                  onApplyAzimuthToShading={(az) => {
                    setShadingTargetAzimuth(az);
                    setActiveTab('shading');
                  }}
                />
                <WindWheel
                  sectors={analysis.windRose}
                  dominantFa={analysis.summary.dominantPrevailingWindFa}
                  summerWindFa={analysis.summary.summerCoolingWindFa}
                  winterWindFa={analysis.summary.winterColdWindFa}
                />
              </div>
            )}

            {activeTab === 'shading' && (
              <ShadingStudio
                sessionId={sessionId}
                facadeProfiles={analysis.facadeShading}
                optimalFormAzimuth={analysis.orientation.bestMainFacadeAzimuthDeg}
                initialAzimuth={shadingTargetAzimuth}
                latitudeDeg={analysis.location.latitude}
              />
            )}

            <section
              className={activeTab === 'guidelines' ? '' : 'print-only-section'}
              style={{ display: activeTab === 'guidelines' ? 'block' : 'none' }}
            >
              <div className="rec-grid">
                {analysis.recommendations.map((rec) => (
                  <article key={rec.id} className={`rec-card ${rec.priority}`}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <h3 className="card-title">{rec.titleFa}</h3>
                      <span
                        className={`badge ${
                          rec.priority === 'critical'
                            ? 'badge-amber'
                            : rec.priority === 'high'
                            ? 'badge-emerald'
                            : 'badge-info'
                        }`}
                      >
                        {rec.metricBadge}
                      </span>
                    </div>
                    <p style={{ margin: 0, fontSize: '0.89rem', color: 'var(--text)' }}>
                      {rec.summaryFa}
                    </p>
                    <ul className="rec-bullets">
                      {rec.bulletsFa.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>
            </section>
          </>
        )}

        {!analysis && !loading && (
          <div className="empty-state">
            <Wind size={40} color="var(--primary)" />
            <h3>نام شهر را جستجو کنید یا فایل EPW آپلود نمایید</h3>
            <p style={{ color: 'var(--text-muted)' }}>
              نرم‌افزار به‌طور خودکار فایل EPW را یافته، تحلیل کامل Climate Consultant 6.0 را اجرا کرده و پیشنهادهای معماری را ارائه می‌دهد.
            </p>
          </div>
        )}
      </main>

      <footer
        style={{
          borderTop: '1px solid var(--border)',
          background: 'var(--surface)',
          padding: '14px 24px',
          textAlign: 'center',
          fontSize: '0.82rem',
          color: 'var(--text-muted)',
        }}
      >
        <strong style={{ color: 'var(--text)' }}>
          © تمام حقوق این برنامه متعلق به کیارش شجاع الدینی است.
        </strong>{' '}
        <span style={{ opacity: 0.85 }}>
          | اقلیم‌یار معماری — تحلیلگر هوشمند EPW و موتور Climate Consultant 6.0
        </span>
      </footer>
    </div>
  );
}
