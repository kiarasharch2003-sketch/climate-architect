import type { ClimateAnalysisResult, StrategyId } from '../../shared/types.ts';
import { evaluateSelectedStrategies } from '../../shared/climateEngine.ts';

function esc(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Build a clean, 100% self-contained RTL Persian HTML architectural climate report
 * that can be shared via Telegram / WhatsApp / Email and opened in any browser offline!
 */
export function downloadStandaloneHtmlReport(
  analysis: ClimateAnalysisResult,
  selectedStrategyIds: Set<StrategyId>
) {
  const city = analysis.location.cityFa || analysis.location.city;
  const liveEval = evaluateSelectedStrategies(analysis.hourlyMasks, selectedStrategyIds);
  const originLabel =
    analysis.location.dataOrigin === 'live-epw'
      ? `فایل EPW واقعی (${analysis.location.source})`
      : analysis.location.dataOrigin === 'uploaded-epw'
      ? `فایل EPW آپلودشده (${analysis.location.source})`
      : 'داده مرجع آفلاین WMO (توصیه می‌شود برای طراحی نهایی از EPW آنلاین استفاده شود)';

  const html = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>گزارش طراحی اقلیمی ${esc(city)} — اقلیم‌یار (Climate Consultant 6.0)</title>
<link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;600;700;800&display=swap" rel="stylesheet" />
<style>
  body { font-family: 'Vazirmatn', Tahoma, sans-serif; margin: 0; background: #f6f5f1; color: #1c1b18; line-height: 1.75; }
  .wrap { max-width: 1020px; margin: 24px auto; padding: 28px 32px; background: #fff; border-radius: 16px; border: 1px solid #e2ded5; }
  h1 { margin: 0 0 6px; font-size: 1.5rem; color: #134e4a; }
  h2 { margin: 26px 0 10px; font-size: 1.12rem; color: #0f766e; border-bottom: 2px solid #e6f4f1; padding-bottom: 6px; }
  .meta { color: #5c584f; font-size: 0.85rem; margin-bottom: 16px; }
  .summary { background: #f0fdfa; border-right: 4px solid #0f766e; padding: 14px 18px; border-radius: 10px; font-size: 0.94rem; }
  .warn { background: #fef3c7; border: 1px solid #fcd34d; color: #92400e; padding: 10px 14px; border-radius: 10px; font-size: 0.85rem; margin-bottom: 14px; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(155px, 1fr)); gap: 10px; margin: 16px 0; }
  .kpi { background: #faf9f5; border: 1px solid #e2ded5; border-radius: 10px; padding: 12px; }
  .kpi .lbl { font-size: 0.76rem; color: #5c584f; }
  .kpi .val { font-size: 1.25rem; font-weight: 800; color: #1c1b18; }
  table { width: 100%; border-collapse: collapse; font-size: 0.84rem; margin-top: 8px; }
  th, td { border-bottom: 1px solid #e2ded5; padding: 8px 9px; text-align: right; }
  th { background: #f0eee8; color: #475569; }
  .rec { border: 1px solid #e2ded5; border-top: 3px solid #0f766e; border-radius: 10px; padding: 14px 16px; margin-bottom: 12px; break-inside: avoid; }
  .rec h3 { margin: 0 0 6px; font-size: 0.98rem; }
  .rec ul { margin: 6px 0 0; padding-right: 18px; font-size: 0.88rem; color: #475569; }
  .footer { margin-top: 28px; text-align: center; font-size: 0.78rem; color: #858075; border-top: 1px solid #e2ded5; padding-top: 12px; }
  @media print { body { background: #fff; } .wrap { border: none; margin: 0; padding: 0; } }
</style>
</head>
<body>
<div class="wrap">
  <h1>گزارش جامع تحلیل اقلیمی و طراحی معماری — ${esc(city)} (${esc(analysis.location.city)})</h1>
  <div class="meta">
    اقلیم: <strong>${esc(analysis.summary.iranClimateZoneFa)}</strong> (${esc(analysis.summary.koppenNameFa)}) |
    عرض ${analysis.location.latitude.toFixed(2)}°، طول ${analysis.location.longitude.toFixed(2)}°، ارتفاع ${Math.round(analysis.location.elevation)} متر |
    منبع داده: <strong>${esc(originLabel)}</strong>
  </div>

  ${
    analysis.location.dataOrigin === 'offline-reference'
      ? '<div class="warn"><strong>توجه شفافیت داده:</strong> این گزارش بر پایه داده مرجع آفلاین WMO تولید شده است. برای استناد مهندسی نهایی، فایل EPW رسمی را به‌صورت آنلاین یا دستی بارگذاری کنید.</div>'
      : ''
  }

  <div class="summary">${esc(analysis.executiveSummaryFa)}</div>

  <div class="kpis">
    <div class="kpi"><div class="lbl">میانگین دما (بازه)</div><div class="val">${analysis.summary.annualMeanTempC}°C</div><div class="lbl">${analysis.summary.annualMinTempC}° تا ${analysis.summary.annualMaxTempC}°</div></div>
    <div class="kpi"><div class="lbl">آسایش طبیعی</div><div class="val">${liveEval.comfortPct}%</div><div class="lbl">${liveEval.comfortHours} ساعت</div></div>
    <div class="kpi"><div class="lbl">آسایش با راهبردهای انتخابی</div><div class="val" style="color:#059669">${liveEval.passiveUnionPct}%</div><div class="lbl">سرمایش مکانیکی: ${liveEval.remainingMechCoolPct}% | گرمایش: ${liveEval.remainingMechHeatPct}%</div></div>
    <div class="kpi"><div class="lbl">چرخش بهینه فرم</div><div class="val">${analysis.orientation.bestMainFacadeAzimuthDeg}°</div><div class="lbl">کاهش بار تابستان: ${analysis.orientation.solarLoadReductionPct}%</div></div>
    <div class="kpi"><div class="lbl">نوسان دمای روزانه / رطوبت</div><div class="val">${analysis.summary.meanDiurnalSwingC}°C / ${analysis.summary.annualMeanRH}%</div><div class="lbl">HDD18: ${analysis.summary.hdd18} | CDD18: ${analysis.summary.cdd18}</div></div>
    <div class="kpi"><div class="lbl">تابش سالانه / باد غالب</div><div class="val">${analysis.summary.annualGhiKwhM2} kWh/m²</div><div class="lbl">${esc(analysis.summary.dominantPrevailingWindFa)} (${analysis.summary.meanWindSpeedMs} m/s)</div></div>
  </div>

  <h2>۱. جدول راهبردهای ۱۶گانه Climate Consultant 6.0</h2>
  <table>
    <thead><tr><th>#</th><th>راهبرد اقلیمی</th><th>عنوان انگلیسی</th><th>ساعات</th><th>درصد سال</th><th>وضعیت در بسته انتخابی</th></tr></thead>
    <tbody>
      ${analysis.strategies
        .map(
          (s) =>
            `<tr><td>${s.number}</td><td><strong>${esc(s.nameFa)}</strong></td><td>${esc(
              s.nameEn
            )}</td><td>${s.hours}</td><td><strong>${s.percent}%</strong></td><td>${
              selectedStrategyIds.has(s.id) ? '✓ انتخاب‌شده' : '—'
            }</td></tr>`
        )
        .join('')}
    </tbody>
  </table>

  <h2>۲. جدول زاویه برش، عمق سایه‌بان و نسبت پنجره (WWR) برای ۸ جهت نما</h2>
  <table>
    <thead><tr><th>جهت نما</th><th>تابش داغ (kWh/m²)</th><th>زاویه برش (VSA)</th><th>نسبت عمق/ارتفاع (D/H)</th><th>مهار تابش داغ</th><th>WWR پیشنهادی</th><th>نوع سایه‌بان پیشنهادی</th></tr></thead>
    <tbody>
      ${analysis.facadeShading
        .map(
          (f) =>
            `<tr><td><strong>${esc(f.labelFa)}</strong></td><td>${f.overheatedRadKwhM2}</td><td><strong>${f.optimalVsaDeg}°</strong></td><td><strong>${f.recommendedOverhangDepthRatio}</strong></td><td>${f.overheatedBlockedPct}%</td><td>${f.recommendedWwrPct[0]}–${f.recommendedWwrPct[1]}%</td><td>${esc(f.recommendedDeviceFa)}</td></tr>`
        )
        .join('')}
    </tbody>
  </table>

  <h2>۳. پیشنهادها و دستورالعمل‌های تخصصی طراحی اقلیمی</h2>
  ${analysis.recommendations
    .map(
      (r) => `<div class="rec">
      <h3>${esc(r.titleFa)} <span style="color:#0f766e;font-size:0.84rem">(${esc(r.metricBadge)})</span></h3>
      <div>${esc(r.summaryFa)}</div>
      <ul>${r.bulletsFa.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>
    </div>`
    )
    .join('')}

  <div class="footer">
    تولیدشده با نرم‌افزار اقلیم‌یار معماری (Climate Architect — موتور Climate Consultant 6.0 / ASHRAE 55)<br />
    <strong>© تمام حقوق این برنامه متعلق به کیارش شجاع الدینی است.</strong>
  </div>
</div>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Climate-Report-${analysis.location.city.replace(/[^a-zA-Z0-9_-]+/g, '_')}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
