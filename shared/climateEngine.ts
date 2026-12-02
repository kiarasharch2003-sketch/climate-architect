import type {
  ArchitecturalRecommendation,
  ClimateAnalysisResult,
  ClimateSummaryKPIs,
  ComfortModelId,
  EpwData,
  HourlyChartSample,
  MonthlyStats,
  PsychroPoint,
  StrategyId,
  StrategyResult,
  WindSector,
} from './types.ts';
import { humidityRatioGPerKg, wetBulbTempC } from './psychrometrics.ts';
import {
  computeFacadeShadingProfiles,
  computeOptimalOrientation,
  computeSolarPosition,
  type SolarPosition,
} from './solarGeometry.ts';

const PERSIAN_MONTHS = [
  'ژانویه (دی–بهمن)',
  'فوریه (بهمن–اسفند)',
  'مارس (اسفند–فروردین)',
  'آوریل (فروردین–اردیبهشت)',
  'مه (اردیبهشت–خرداد)',
  'ژوئن (خرداد–تیر)',
  'ژوئیه (تیر–مرداد)',
  'اوت (مرداد–شهریور)',
  'سپتامبر (شهریور–مهر)',
  'اکتبر (مهر–آبان)',
  'نوامبر (آبان–آذر)',
  'دسامبر (آذر–دی)',
];

const PERSIAN_MONTHS_SHORT = [
  'ژانویه',
  'فوریه',
  'مارس',
  'آوریل',
  'مه',
  'ژوئن',
  'ژوئیه',
  'اوت',
  'سپتامبر',
  'اکتبر',
  'نوامبر',
  'دسامبر',
];

const COMPASS_16: Array<{ en: string; fa: string }> = [
  { en: 'N', fa: 'شمال' },
  { en: 'NNE', fa: 'شمال-شمال‌شرق' },
  { en: 'NE', fa: 'شمال‌شرق' },
  { en: 'ENE', fa: 'شرق-شمال‌شرق' },
  { en: 'E', fa: 'شرق' },
  { en: 'ESE', fa: 'شرق-جنوب‌شرق' },
  { en: 'SE', fa: 'جنوب‌شرق' },
  { en: 'SSE', fa: 'جنوب-جنوب‌شرق' },
  { en: 'S', fa: 'جنوب' },
  { en: 'SSW', fa: 'جنوب-جنوب‌غرب' },
  { en: 'SW', fa: 'جنوب‌غرب' },
  { en: 'WSW', fa: 'غرب-جنوب‌غرب' },
  { en: 'W', fa: 'غرب' },
  { en: 'WNW', fa: 'غرب-شمال‌غرب' },
  { en: 'NW', fa: 'شمال‌غرب' },
  { en: 'NNW', fa: 'شمال-شمال‌غرب' },
];

export const STRATEGY_ORDER: StrategyId[] = [
  'comfort', // bit 0
  'sun_shading', // bit 1
  'high_thermal_mass', // bit 2
  'high_thermal_mass_night_flush', // bit 3
  'direct_evaporative', // bit 4
  'two_stage_evaporative', // bit 5
  'natural_ventilation', // bit 6
  'fan_forced_ventilation', // bit 7
  'internal_heat_gain', // bit 8
  'passive_solar_low_mass', // bit 9
  'passive_solar_high_mass', // bit 10
  'wind_protection', // bit 11
  'humidification', // bit 12
  'dehumidification', // bit 13
  'mechanical_cooling', // bit 14
  'mechanical_heating', // bit 15
];

// Bit flags in hourlyMasks above bit 15
const MASK_HOT = 1 << 16;
const MASK_COLD = 1 << 17;
const MASK_HUMID_IN_BAND = 1 << 18;
const MASK_DRY_IN_BAND = 1 << 19;

// Passive strategy bits that actually resolve discomfort (excludes sun_shading & wind_protection which are modifiers)
const PASSIVE_COOL_BITS: StrategyId[] = [
  'high_thermal_mass',
  'high_thermal_mass_night_flush',
  'direct_evaporative',
  'two_stage_evaporative',
  'natural_ventilation',
  'fan_forced_ventilation',
];

const PASSIVE_HEAT_BITS: StrategyId[] = [
  'internal_heat_gain',
  'passive_solar_low_mass',
  'passive_solar_high_mass',
];

/**
 * Live Climate Consultant 6.0 recalculation!
 * Given hourlyMasks and the user's currently checked strategy IDs,
 * computes exact union Passive+Comfort %, Remaining Mechanical Cooling %,
 * Remaining Mechanical Heating %, and Remaining Dehumid/Humid % with zero double-counting.
 */
export function evaluateSelectedStrategies(
  hourlyMasks: number[],
  selectedIds: Set<StrategyId>
): {
  totalHours: number;
  comfortHours: number;
  comfortPct: number;
  passiveUnionHours: number;
  passiveUnionPct: number;
  remainingMechCoolHours: number;
  remainingMechCoolPct: number;
  remainingMechHeatHours: number;
  remainingMechHeatPct: number;
  remainingHumidDehumidHours: number;
  remainingHumidDehumidPct: number;
  activeRequiredPct: number;
} {
  const n = Math.max(1, hourlyMasks.length);
  let selectedCoolMask = 0;
  let selectedHeatMask = 0;

  for (const id of PASSIVE_COOL_BITS) {
    if (selectedIds.has(id)) selectedCoolMask |= 1 << STRATEGY_ORDER.indexOf(id);
  }
  for (const id of PASSIVE_HEAT_BITS) {
    if (selectedIds.has(id)) selectedHeatMask |= 1 << STRATEGY_ORDER.indexOf(id);
  }
  const includeComfort = selectedIds.has('comfort') ? 1 : 0;

  let comfortHours = 0;
  let passiveUnionHours = 0;
  let remainingMechCoolHours = 0;
  let remainingMechHeatHours = 0;
  let remainingHumidDehumidHours = 0;

  for (let i = 0; i < hourlyMasks.length; i++) {
    const m = hourlyMasks[i];
    const isComfort = (m & 1) !== 0;
    if (isComfort) comfortHours++;

    const coveredBySelected =
      (includeComfort && isComfort) ||
      (m & selectedCoolMask) !== 0 ||
      (m & selectedHeatMask) !== 0;

    if (coveredBySelected) {
      passiveUnionHours++;
    } else if ((m & MASK_HOT) !== 0) {
      remainingMechCoolHours++;
    } else if ((m & MASK_COLD) !== 0) {
      remainingMechHeatHours++;
    } else if ((m & (MASK_HUMID_IN_BAND | MASK_DRY_IN_BAND)) !== 0) {
      remainingHumidDehumidHours++;
    }
  }

  const pct = (v: number) => Number(((v / n) * 100).toFixed(1));
  const passiveUnionPct = pct(passiveUnionHours);

  return {
    totalHours: n,
    comfortHours,
    comfortPct: pct(comfortHours),
    passiveUnionHours,
    passiveUnionPct,
    remainingMechCoolHours,
    remainingMechCoolPct: pct(remainingMechCoolHours),
    remainingMechHeatHours,
    remainingMechHeatPct: pct(remainingMechHeatHours),
    remainingHumidDehumidHours,
    remainingHumidDehumidPct: pct(remainingHumidDehumidHours),
    activeRequiredPct: Number(Math.max(0, 100 - passiveUnionPct).toFixed(1)),
  };
}

/**
 * Exact ASHRAE 55-2004 / California Energy Code / Adaptive 55-2010 comfort bounds
 * including slanted Effective Temperature (ET*) upper temperature limit!
 */
export function comfortBoundsForModel(
  model: ComfortModelId,
  monthlyMeanTempC?: number
): {
  lowC: number;
  highDryC: number; // Upper temp at W = 0 g/kg (slants left with humidity)
  etSlopeCPerGKg: number; // °C shift per g/kg humidity ratio (ASHRAE 55 ET* slope)
  maxW: number;
  minRh: number;
  maxRh: number; // 100 means no separate RH cap (ASHRAE 55-2004 caps W <= 12 g/kg only)
} {
  if (model === 'ashrae55_2004') {
    // Official ASHRAE 55-2004: Winter (1.0 clo) 19.5°C to Summer (0.5 clo) 26.8°C at low W,
    // slanting down to ~25.0°C at W = 12 g/kg, NO separate 80% RH cap!
    return {
      lowC: 19.5,
      highDryC: 26.8,
      etSlopeCPerGKg: 0.15,
      maxW: 12.0,
      minRh: 0, // ASHRAE 55-2004 has no lower humidity limit (we keep 15% for dryness warning)
      maxRh: 100,
    };
  }
  if (model === 'adaptive_55_2010') {
    const tOut =
      monthlyMeanTempC !== undefined ? Math.max(10, Math.min(33.5, monthlyMeanTempC)) : 20;
    const tComf = 0.31 * tOut + 17.8;
    return {
      lowC: Number((tComf - 3.5).toFixed(1)),
      highDryC: Number((tComf + 3.5).toFixed(1)),
      etSlopeCPerGKg: 0.08,
      maxW: 14.0,
      minRh: 15,
      maxRh: 90,
    };
  }
  // Default: California Energy Code (Climate Consultant 6.0 default)
  // 20.0°C (68°F) to 26.7°C (80°F) at low W, slanted ET* upper edge, W <= 12 g/kg, RH <= 85%
  return {
    lowC: 20.0,
    highDryC: 27.2,
    etSlopeCPerGKg: 0.14,
    maxW: 12.0,
    minRh: 20,
    maxRh: 85,
  };
}

/**
 * Compute slanted upper comfort dry-bulb limit at humidity ratio w (g/kg)
 */
function comfortUpperTempAtW(
  bounds: ReturnType<typeof comfortBoundsForModel>,
  wGPerKg: number
): number {
  return bounds.highDryC - bounds.etSlopeCPerGKg * Math.max(0, wGPerKg - 3.0);
}

/**
 * Helper to create psychrometric polygon boundary for a strategy zone
 */
function rectPoly(
  t1: number,
  t2: number,
  w1: number,
  w2: number,
  pressurePa: number
): PsychroPoint[] {
  const cap = (t: number, w: number) => Math.min(w, humidityRatioGPerKg(t, 100, pressurePa));
  return [
    { t: t1, w: cap(t1, w1) },
    { t: t2, w: cap(t2, w1) },
    { t: t2, w: cap(t2, w2) },
    { t: t1, w: cap(t1, w2) },
  ];
}

/**
 * Slanted ASHRAE 55 / CC 6.0 Comfort Zone Polygon (authentic ET* slanted right edge!)
 */
function comfortPolygon(
  bounds: ReturnType<typeof comfortBoundsForModel>,
  pressurePa: number
): PsychroPoint[] {
  const wLow = bounds.minRh > 0 ? humidityRatioGPerKg(bounds.lowC, bounds.minRh, pressurePa) : 0.5;
  const wLowRight =
    bounds.minRh > 0 ? humidityRatioGPerKg(bounds.highDryC, bounds.minRh, pressurePa) : 0.5;
  const tRightTop = comfortUpperTempAtW(bounds, bounds.maxW);
  const wLeftTop = Math.min(bounds.maxW, humidityRatioGPerKg(bounds.lowC, bounds.maxRh, pressurePa));
  return [
    { t: bounds.lowC, w: wLow },
    { t: bounds.highDryC, w: wLowRight },
    { t: tRightTop, w: bounds.maxW },
    { t: bounds.lowC, w: wLeftTop },
  ];
}

function classifyClimate(
  annualMeanT: number,
  warmestMonthMeanT: number,
  coldestMonthMeanT: number,
  annualMeanRH: number,
  totalPrecipMm: number,
  meanDiurnalSwing: number,
  countryCode: string = ''
): { koppenCode: string; koppenNameFa: string; iranZoneFa: string } {
  const isIran = countryCode.toUpperCase() === 'IRN' || countryCode.toUpperCase() === 'IR';
  let koppenCode = 'BSk';
  let koppenNameFa = 'نیمه‌خشک استپی سرد';
  let iranZoneFa = 'اقلیم گرم و خشک';

  const effectivePrecip =
    totalPrecipMm > 20
      ? totalPrecipMm
      : annualMeanRH > 72
      ? 950
      : annualMeanRH > 58
      ? 480
      : annualMeanRH >= 37
      ? 240
      : 110;

  if (coldestMonthMeanT >= 18 && annualMeanRH >= 65) {
    koppenCode = 'Aw';
    koppenNameFa = 'گرمسیری مرطوب (ساوانا)';
    iranZoneFa = isIran ? 'اقلیم گرم و مرطوب (سواحل جنوبی)' : 'اقلیم گرم و مرطوب';
  } else if (effectivePrecip < 200 && annualMeanRH < 52) {
    koppenCode = annualMeanT >= 18 ? 'BWh' : 'BWk';
    koppenNameFa = annualMeanT >= 18 ? 'بیابانی گرم و خشک (BWh)' : 'بیابانی سرد و خشک (BWk)';
    iranZoneFa =
      coldestMonthMeanT < 3
        ? isIran
          ? 'اقلیم گرم و خشک با زمستان سرد (فلات مرکزی)'
          : 'اقلیم خشک با زمستان سرد'
        : 'اقلیم گرم و خشک بیابانی';
  } else if (effectivePrecip < 420 && annualMeanRH < 60) {
    koppenCode = annualMeanT >= 18 ? 'BSh' : 'BSk';
    koppenNameFa = annualMeanT >= 18 ? 'نیمه‌خشک گرم (BSh)' : 'نیمه‌خشک معتدل/سرد (BSk)';
    iranZoneFa =
      coldestMonthMeanT < 2.5
        ? 'اقلیم سرد و کوهستانی (نیمه‌خشک)'
        : isIran
        ? 'اقلیم گرم و خشک (فلات مرکزی)'
        : 'اقلیم نیمه‌خشک معتدل';
  } else if (coldestMonthMeanT < 0) {
    koppenCode = warmestMonthMeanT >= 22 ? 'Dsa' : 'Dsb';
    koppenNameFa =
      warmestMonthMeanT >= 22 ? 'قاره‌ای سرد با تابستان گرم (Dsa)' : 'سرد کوهستانی (Dsb)';
    iranZoneFa = 'اقلیم سرد و کوهستانی';
  } else if (annualMeanRH >= 62 && warmestMonthMeanT >= 27 && coldestMonthMeanT >= 12) {
    koppenCode = 'BWh-Humid';
    koppenNameFa = 'ساحلی بسیار گرم و شرجی';
    iranZoneFa = isIran ? 'اقلیم گرم و مرطوب (سواحل جنوبی)' : 'اقلیم گرم و مرطوب ساحلی';
  } else if (annualMeanRH >= 66 && meanDiurnalSwing < 10.5) {
    koppenCode = warmestMonthMeanT >= 22 ? 'Cfa' : 'Cfb';
    koppenNameFa = warmestMonthMeanT >= 22 ? 'معتدل و مرطوب (Cfa)' : 'اقیانوسی معتدل و مرطوب (Cfb)';
    iranZoneFa = isIran ? 'اقلیم معتدل و مرطوب (سواحل خزری)' : 'اقلیم معتدل و مرطوب';
  } else {
    koppenCode = warmestMonthMeanT >= 22 ? 'Csa' : 'Csb';
    koppenNameFa =
      warmestMonthMeanT >= 22 ? 'مدیترانه‌ای با تابستان گرم (Csa)' : 'معتدل مدیترانه‌ای (Csb)';
    iranZoneFa = coldestMonthMeanT < 4 ? 'اقلیم سرد تا معتدل کوهستانی' : 'اقلیم معتدل';
  }

  return { koppenCode, koppenNameFa, iranZoneFa };
}

/**
 * Run the full Climate Consultant 6.0 bioclimatic analysis on an EPW dataset.
 */
export function analyzeEpwClimate(
  epw: EpwData,
  comfortModel: ComfortModelId = 'california_2013',
  aspectRatio: number = 1.6
): ClimateAnalysisResult {
  const { location, records } = epw;
  const totalHours = records.length;

  // 1. Precompute solar position & psychrometrics for every hour
  const solarPositions: SolarPosition[] = new Array(totalHours);
  const wArr = new Float64Array(totalHours);
  const wbArr = new Float64Array(totalHours);
  let meanPressure = 0;

  for (let i = 0; i < totalHours; i++) {
    const r = records[i];
    solarPositions[i] = computeSolarPosition(
      r.month,
      r.day,
      r.hour,
      location.latitude,
      location.longitude,
      location.timezone
    );
    wArr[i] = humidityRatioGPerKg(r.dryBulbC, r.relHumidity, r.atmPressurePa);
    wbArr[i] = wetBulbTempC(r.dryBulbC, r.relHumidity);
    meanPressure += r.atmPressurePa;
  }
  meanPressure /= Math.max(1, totalHours);

  // 2. Daily stats for Thermal Mass & Passive Solar rules
  const dayKey = (m: number, d: number) => `${m}-${d}`;
  const dailyMap = new Map<
    string,
    { minT: number; maxT: number; ghiSum: number; maxGhi: number }
  >();
  for (const r of records) {
    const k = dayKey(r.month, r.day);
    const cur = dailyMap.get(k);
    if (!cur) {
      dailyMap.set(k, {
        minT: r.dryBulbC,
        maxT: r.dryBulbC,
        ghiSum: r.globalHorizRad,
        maxGhi: r.globalHorizRad,
      });
    } else {
      if (r.dryBulbC < cur.minT) cur.minT = r.dryBulbC;
      if (r.dryBulbC > cur.maxT) cur.maxT = r.dryBulbC;
      cur.ghiSum += r.globalHorizRad;
      if (r.globalHorizRad > cur.maxGhi) cur.maxGhi = r.globalHorizRad;
    }
  }

  // Monthly means (for Adaptive Comfort)
  const monthlyMeanTemps = new Array(12).fill(0);
  const monthlyCounts = new Array(12).fill(0);
  for (const r of records) {
    monthlyMeanTemps[r.month - 1] += r.dryBulbC;
    monthlyCounts[r.month - 1]++;
  }
  for (let m = 0; m < 12; m++) {
    monthlyMeanTemps[m] = monthlyCounts[m] > 0 ? monthlyMeanTemps[m] / monthlyCounts[m] : 20;
  }

  const baseBounds = comfortBoundsForModel(comfortModel);
  const nominalHighC = Number(comfortUpperTempAtW(baseBounds, 8.0).toFixed(1));

  // 3. Evaluate all 16 Climate Consultant 6.0 Strategies & build hourlyMasks
  const counts: Record<StrategyId, number> = {
    comfort: 0,
    sun_shading: 0,
    high_thermal_mass: 0,
    high_thermal_mass_night_flush: 0,
    direct_evaporative: 0,
    two_stage_evaporative: 0,
    natural_ventilation: 0,
    fan_forced_ventilation: 0,
    internal_heat_gain: 0,
    passive_solar_low_mass: 0,
    passive_solar_high_mass: 0,
    wind_protection: 0,
    humidification: 0,
    dehumidification: 0,
    mechanical_cooling: 0,
    mechanical_heating: 0,
  };

  const hourlyMasks: number[] = new Array(totalHours);

  let hdd18Sum = 0;
  let cdd18Sum = 0;
  let cdd24Sum = 0;
  let frostHours = 0;
  let extremeHotHours = 0;
  let sumTemp = 0;
  let minTemp = Infinity;
  let maxTemp = -Infinity;
  let sumRh = 0;
  let sumGhi = 0;
  let sumDni = 0;
  let sumWind = 0;
  let totalPrecipMm = 0;

  const windSectors: WindSector[] = COMPASS_16.map((c, idx) => ({
    index: idx,
    labelEn: c.en,
    labelFa: c.fa,
    azimuthDeg: idx * 22.5,
    totalHours: 0,
    percent: 0,
    avgSpeed: 0,
    coldHours: 0,
    comfortHours: 0,
    hotHours: 0,
  }));

  const hourlySamples: HourlyChartSample[] = [];
  const sampleStride = totalHours > 6000 ? 2 : 1;

  for (let i = 0; i < totalHours; i++) {
    const r = records[i];
    const w = wArr[i];
    const wb = wbArr[i];
    const sp = solarPositions[i];
    const daily = dailyMap.get(dayKey(r.month, r.day))!;
    const swing = daily.maxT - daily.minT;

    const bounds =
      comfortModel === 'adaptive_55_2010'
        ? comfortBoundsForModel(comfortModel, monthlyMeanTemps[r.month - 1])
        : baseBounds;

    const t = r.dryBulbC;
    const rh = r.relHumidity;
    const highAtW = comfortUpperTempAtW(bounds, w);

    sumTemp += t;
    if (t < minTemp) minTemp = t;
    if (t > maxTemp) maxTemp = t;
    sumRh += rh;
    sumGhi += r.globalHorizRad;
    sumDni += r.directNormalRad;
    sumWind += r.windSpeed;
    totalPrecipMm += r.precipMm;

    if (t < 18) hdd18Sum += (18 - t) / 24;
    if (t > 18) cdd18Sum += (t - 18) / 24;
    if (t > 24) cdd24Sum += (t - 24) / 24;
    if (t <= 0) frostHours++;
    if (t >= 35) extremeHotHours++;

    if (r.windSpeed >= 0.4) {
      const secIdx = Math.floor(((r.windDirection + 11.25) % 360) / 22.5);
      const sec = windSectors[secIdx];
      sec.totalHours++;
      sec.avgSpeed += r.windSpeed;
      if (t < 18) sec.coldHours++;
      else if (t <= 26) sec.comfortHours++;
      else sec.hotHours++;
    }

    // --- Climate Consultant 6.0 Strategy Membership (Slanted ET* Comfort!) ---
    const isComfort =
      t >= bounds.lowC &&
      t <= highAtW &&
      w <= bounds.maxW &&
      rh >= bounds.minRh &&
      rh <= bounds.maxRh;

    const isHot = t > highAtW;
    const isCold = t < bounds.lowC;

    const isSunShading = t >= bounds.lowC + 3.5 && r.globalHorizRad >= 100;

    const isHighThermalMass =
      isHot && t <= highAtW + 7.2 && w <= 13.5 && wb <= 21.8 && swing >= 7.5;

    const isNightFlushMass =
      isHot &&
      t <= highAtW + 12.0 &&
      w <= 14.5 &&
      wb <= 22.8 &&
      swing >= 10.0 &&
      daily.minT <= highAtW - 1.5;

    const isDirectEvap = isHot && t <= 39.5 && wb <= 20.0 && w <= 12.0;

    const isTwoStageEvap = isHot && t <= 43.5 && wb <= 22.2 && w <= 13.5;

    const isNatVent = isHot && t <= highAtW + 4.5 && rh <= 85 && w <= 16.5;

    const isFanVent = isHot && t <= highAtW + 3.5 && rh <= 90 && w <= 16.0;

    const isInternalGain = isCold && t >= bounds.lowC - 7.2 && w <= 12.5;

    const isPassiveSolarLow =
      isCold &&
      t >= bounds.lowC - 10.5 &&
      (r.globalHorizRad >= 140 || daily.maxGhi >= 300);

    const isPassiveSolarHigh =
      isCold && t >= bounds.lowC - 13.5 && daily.ghiSum >= 2400;

    const isWindProt = t < bounds.lowC - 2.0 && r.windSpeed >= 4.5;

    const isHumidOnly = !isHot && !isCold && bounds.minRh > 0 && rh < bounds.minRh;
    const isDehumidOnly = !isHot && !isCold && (w > bounds.maxW || rh > bounds.maxRh);

    // Default CC 6.0 "Standard Passive" (without 2-stage evap) for baseline active calculation;
    // users can dynamically toggle ANY strategy in UI via hourlyMasks!
    const coveredByStandardPassiveCool =
      isHighThermalMass || isNightFlushMass || isDirectEvap || isNatVent || isFanVent;
    const coveredByPassiveHeat = isInternalGain || isPassiveSolarLow || isPassiveSolarHigh;

    const isMechCool = isHot && !coveredByStandardPassiveCool;
    const isMechHeat = isCold && !coveredByPassiveHeat;

    let mask = 0;
    if (isComfort) {
      counts.comfort++;
      mask |= 1 << 0;
    }
    if (isSunShading) {
      counts.sun_shading++;
      mask |= 1 << 1;
    }
    if (isHighThermalMass) {
      counts.high_thermal_mass++;
      mask |= 1 << 2;
    }
    if (isNightFlushMass) {
      counts.high_thermal_mass_night_flush++;
      mask |= 1 << 3;
    }
    if (isDirectEvap) {
      counts.direct_evaporative++;
      mask |= 1 << 4;
    }
    if (isTwoStageEvap) {
      counts.two_stage_evaporative++;
      mask |= 1 << 5;
    }
    if (isNatVent) {
      counts.natural_ventilation++;
      mask |= 1 << 6;
    }
    if (isFanVent) {
      counts.fan_forced_ventilation++;
      mask |= 1 << 7;
    }
    if (isInternalGain) {
      counts.internal_heat_gain++;
      mask |= 1 << 8;
    }
    if (isPassiveSolarLow) {
      counts.passive_solar_low_mass++;
      mask |= 1 << 9;
    }
    if (isPassiveSolarHigh) {
      counts.passive_solar_high_mass++;
      mask |= 1 << 10;
    }
    if (isWindProt) {
      counts.wind_protection++;
      mask |= 1 << 11;
    }
    if (isHumidOnly) {
      counts.humidification++;
      mask |= 1 << 12;
    }
    if (isDehumidOnly) {
      counts.dehumidification++;
      mask |= 1 << 13;
    }
    if (isMechCool) {
      counts.mechanical_cooling++;
      mask |= 1 << 14;
    }
    if (isMechHeat) {
      counts.mechanical_heating++;
      mask |= 1 << 15;
    }

    if (isHot) mask |= MASK_HOT;
    if (isCold) mask |= MASK_COLD;
    if (isDehumidOnly) mask |= MASK_HUMID_IN_BAND;
    if (isHumidOnly) mask |= MASK_DRY_IN_BAND;

    hourlyMasks[i] = mask;

    if (i % sampleStride === 0) {
      hourlySamples.push({
        month: r.month,
        day: r.day,
        hour: r.hour,
        t: Number(t.toFixed(1)),
        rh: Math.round(rh),
        w: Number(w.toFixed(2)),
        solarAlt: Number(sp.altitudeDeg.toFixed(1)),
        solarAz: Number(sp.azimuthDeg.toFixed(1)),
        ghi: Math.round(r.globalHorizRad),
        zone: isComfort ? 'comfort' : isHot ? 'hot' : 'cold',
      });
    }
  }

  // Finalize wind rose
  const totalWindHours = windSectors.reduce((s, w) => s + w.totalHours, 0);
  for (const s of windSectors) {
    s.avgSpeed = s.totalHours > 0 ? Number((s.avgSpeed / s.totalHours).toFixed(1)) : 0;
    s.percent = totalWindHours > 0 ? Number(((s.totalHours / totalWindHours) * 100).toFixed(1)) : 0;
  }

  const dominantWind = [...windSectors].sort((a, b) => b.totalHours - a.totalHours)[0];
  const summerCoolWind = [...windSectors].sort(
    (a, b) => b.comfortHours + b.hotHours * 0.6 - (a.comfortHours + a.hotHours * 0.6)
  )[0];
  const winterColdWind = [...windSectors].sort((a, b) => b.coldHours - a.coldHours)[0];

  // Auto-select CC 6.0 "Best Set of Design Strategies" based on actual effectiveness (>= 2% hours)
  const bestSetStrategyIds: StrategyId[] = ['comfort'];
  const candidateBest: StrategyId[] = [
    'sun_shading',
    'high_thermal_mass_night_flush',
    'direct_evaporative',
    'natural_ventilation',
    'fan_forced_ventilation',
    'internal_heat_gain',
    'passive_solar_high_mass',
  ];
  for (const cid of candidateBest) {
    if ((counts[cid] / totalHours) * 100 >= 2.0) {
      bestSetStrategyIds.push(cid);
    }
  }

  const baselineEval = evaluateSelectedStrategies(hourlyMasks, new Set(bestSetStrategyIds));

  // 4. Monthly stats
  const monthly: MonthlyStats[] = [];
  let sumDailySwing = 0;
  let swingCount = 0;

  for (let m = 1; m <= 12; m++) {
    const mRecs = records.filter((r) => r.month === m);
    if (mRecs.length === 0) continue;

    let mMin = Infinity;
    let mMax = -Infinity;
    let mSumT = 0;
    let mSumRh = 0;
    let mGhi = 0;
    let mDni = 0;
    let mDhi = 0;
    let mWind = 0;
    let mComfort = 0;
    let mOver = 0;
    let mUnder = 0;

    const dirBins = new Array(16).fill(0);
    const dayMins: number[] = [];
    const dayMaxs: number[] = [];
    const seenDays = new Set<number>();

    const b =
      comfortModel === 'adaptive_55_2010'
        ? comfortBoundsForModel(comfortModel, monthlyMeanTemps[m - 1])
        : baseBounds;

    for (const r of mRecs) {
      if (r.dryBulbC < mMin) mMin = r.dryBulbC;
      if (r.dryBulbC > mMax) mMax = r.dryBulbC;
      mSumT += r.dryBulbC;
      mSumRh += r.relHumidity;
      mGhi += r.globalHorizRad;
      mDni += r.directNormalRad;
      mDhi += r.diffuseHorizRad;
      mWind += r.windSpeed;
      if (r.windSpeed >= 0.4) {
        dirBins[Math.floor(((r.windDirection + 11.25) % 360) / 22.5)]++;
      }

      const wLocal = humidityRatioGPerKg(r.dryBulbC, r.relHumidity, r.atmPressurePa);
      const hiLocal = comfortUpperTempAtW(b, wLocal);
      if (r.dryBulbC >= b.lowC && r.dryBulbC <= hiLocal && wLocal <= b.maxW && r.relHumidity <= b.maxRh)
        mComfort++;
      else if (r.dryBulbC > hiLocal) mOver++;
      else mUnder++;

      if (!seenDays.has(r.day)) {
        seenDays.add(r.day);
        const dStat = dailyMap.get(dayKey(m, r.day));
        if (dStat) {
          dayMins.push(dStat.minT);
          dayMaxs.push(dStat.maxT);
          sumDailySwing += dStat.maxT - dStat.minT;
          swingCount++;
        }
      }
    }

    const meanMin = dayMins.reduce((a, c) => a + c, 0) / Math.max(1, dayMins.length);
    const meanMax = dayMaxs.reduce((a, c) => a + c, 0) / Math.max(1, dayMaxs.length);
    let maxDirIdx = 0;
    for (let d = 1; d < 16; d++) if (dirBins[d] > dirBins[maxDirIdx]) maxDirIdx = d;

    monthly.push({
      month: m,
      nameFa: PERSIAN_MONTHS[m - 1],
      shortFa: PERSIAN_MONTHS_SHORT[m - 1],
      minTemp: Number(mMin.toFixed(1)),
      meanMinTemp: Number(meanMin.toFixed(1)),
      meanTemp: Number((mSumT / mRecs.length).toFixed(1)),
      meanMaxTemp: Number(meanMax.toFixed(1)),
      maxTemp: Number(mMax.toFixed(1)),
      meanRH: Math.round(mSumRh / mRecs.length),
      meanDiurnalSwing: Number((meanMax - meanMin).toFixed(1)),
      ghiKwhM2: Math.round(mGhi / 1000),
      dniKwhM2: Math.round(mDni / 1000),
      dhiKwhM2: Math.round(mDhi / 1000),
      meanWindSpeed: Number((mWind / mRecs.length).toFixed(1)),
      prevailingWindDir: maxDirIdx * 22.5,
      comfortHours: mComfort,
      overheatedHours: mOver,
      underheatedHours: mUnder,
    });
  }

  const meanDiurnalSwingC = Number((sumDailySwing / Math.max(1, swingCount)).toFixed(1));
  const annualMeanTempC = Number((sumTemp / totalHours).toFixed(1));
  const annualMeanRH = Math.round(sumRh / totalHours);

  const summerMonths = monthly.filter((m) =>
    location.latitude >= 0 ? [6, 7, 8].includes(m.month) : [12, 1, 2].includes(m.month)
  );
  const winterMonths = monthly.filter((m) =>
    location.latitude >= 0 ? [12, 1, 2].includes(m.month) : [6, 7, 8].includes(m.month)
  );

  const summerMeanMaxC = Number(
    (
      summerMonths.reduce((s, m) => s + m.meanMaxTemp, 0) / Math.max(1, summerMonths.length)
    ).toFixed(1)
  );
  const winterMeanMinC = Number(
    (
      winterMonths.reduce((s, m) => s + m.meanMinTemp, 0) / Math.max(1, winterMonths.length)
    ).toFixed(1)
  );

  const warmestMonthMean = Math.max(...monthly.map((m) => m.meanTemp));
  const coldestMonthMean = Math.min(...monthly.map((m) => m.meanTemp));

  const { koppenCode, koppenNameFa, iranZoneFa } = classifyClimate(
    annualMeanTempC,
    warmestMonthMean,
    coldestMonthMean,
    annualMeanRH,
    totalPrecipMm,
    meanDiurnalSwingC,
    location.country
  );

  // 5. Build 16 Climate Consultant Strategy objects with slanted ET* Comfort Polygon
  const pct = (n: number) => Number(((n / totalHours) * 100).toFixed(1));
  const L = baseBounds.lowC;
  const H = nominalHighC;
  const P = meanPressure;

  const strategies: StrategyResult[] = [
    {
      id: 'comfort',
      number: 1,
      nameFa: 'آسایش حرارتی بدون سیستم',
      nameEn: 'Comfort Zone',
      category: 'comfort',
      color: '#10b981',
      hours: counts.comfort,
      percent: pct(counts.comfort),
      polygon: comfortPolygon(baseBounds, P),
      descriptionFa: 'ساعات طبیعی سال که بدون نیاز به سرمایش، گرمایش یا تهویه ویژه در محدوده آسایش انسانی (با مرز دمای موثر ET*) قرار دارند.',
      designTipFa: 'بهره‌گیری مستقیم از بازشوهای قابل کنترل برای حفظ شرایط طبیعی در فصول معتدل.',
    },
    {
      id: 'sun_shading',
      number: 2,
      nameFa: 'سایه‌اندازی پنجره‌ها',
      nameEn: 'Sun Shading of Windows',
      category: 'passive',
      color: '#f59e0b',
      hours: counts.sun_shading,
      percent: pct(counts.sun_shading),
      polygon: rectPoly(L + 3.5, 46, 0, 26, P),
      descriptionFa: 'ساعاتی که دمای هوا بالا بوده و تابش خورشید می‌تواند باعث داغ‌شدن فضای داخلی شود.',
      designTipFa: 'اجرای سایه‌بان افقی محاسبه‌شده در نمای جنوبی و لوور عمودی در نماهای شرقی و غربی.',
    },
    {
      id: 'high_thermal_mass',
      number: 3,
      nameFa: 'جرم حرارتی بالا',
      nameEn: 'High Thermal Mass',
      category: 'passive',
      color: '#8b5cf6',
      hours: counts.high_thermal_mass,
      percent: pct(counts.high_thermal_mass),
      polygon: rectPoly(H, H + 7.2, 2.0, 13.5, P),
      descriptionFa: 'مصالح سنگین (آجر، بتن، سنگ، خشت) گرمای روز را جذب کرده و نوسان دمای داخلی را تعدیل می‌کنند.',
      designTipFa: 'قرار دادن جرم حرارتی در لایه داخلی و عایق حرارتی در لایه بیرونی پوسته ساختمان.',
    },
    {
      id: 'high_thermal_mass_night_flush',
      number: 4,
      nameFa: 'جرم حرارتی + تهویه شبانه',
      nameEn: 'High Thermal Mass Night Flushed',
      category: 'passive',
      color: '#6366f1',
      hours: counts.high_thermal_mass_night_flush,
      percent: pct(counts.high_thermal_mass_night_flush),
      polygon: rectPoly(H, H + 12.0, 2.0, 14.5, P),
      descriptionFa: 'تخلیه گرمای ذخیره شده در دیوارها و سقف‌ها با هوای خنک شبانه (بسیار موثر در اقلیم با اختلاف دمای شب و روز بالا).',
      designTipFa: 'طراحی دریچه‌های تخلیه هوای گرم در تراز سقف و کوران امن شبانه در تابستان.',
    },
    {
      id: 'direct_evaporative',
      number: 5,
      nameFa: 'سرمایش تبخیری مستقیم',
      nameEn: 'Direct Evaporative Cooling',
      category: 'passive',
      color: '#06b6d4',
      hours: counts.direct_evaporative,
      percent: pct(counts.direct_evaporative),
      polygon: [
        { t: H, w: 12 },
        { t: 39.5, w: 2 },
        { t: 39.5, w: 7.5 },
        { t: H + 7.5, w: 12 },
      ],
      descriptionFa: 'کاهش دمای هوای خشک از طریق تبخیر آب (کولر آبی، حیاط مرکزی با حوض و آب‌نما، بادگیر مرطوب).',
      designTipFa: 'بسیار کارآمد در شهرهای خشک؛ ترکیب حوض، گیاه و سایه در حیاط مرکزی دمای هوای ورودی را ۴ تا ۸ درجه کاهش می‌دهد.',
    },
    {
      id: 'two_stage_evaporative',
      number: 6,
      nameFa: 'سرمایش تبخیری دو مرحله‌ای',
      nameEn: 'Two-Stage Evaporative Cooling',
      category: 'passive',
      color: '#0ea5e9',
      hours: counts.two_stage_evaporative,
      percent: pct(counts.two_stage_evaporative),
      polygon: [
        { t: H, w: 13.5 },
        { t: 43.5, w: 2 },
        { t: 43.5, w: 9.5 },
        { t: H + 10.5, w: 13.5 },
      ],
      descriptionFa: 'پیش‌سرمایش غیرمستقیم هوا قبل از مرحله تبخیری؛ مناسب دماهای بسیار بالا با مصرف انرژی بسیار کمتر از چیلر.',
      designTipFa: 'بهترین جایگزین کم‌مصرف برای کولر گازی در اوج گرمای تیر و مرداد اقلیم‌های گرم و خشک.',
    },
    {
      id: 'natural_ventilation',
      number: 7,
      nameFa: 'تهویه طبیعی و کوران',
      nameEn: 'Natural Ventilation Cooling',
      category: 'passive',
      color: '#14b8a6',
      hours: counts.natural_ventilation,
      percent: pct(counts.natural_ventilation),
      polygon: rectPoly(H, H + 4.5, 3.0, 16.5, P),
      descriptionFa: 'ایجاد جریان هوای طبیعی از طریق بازشوهای روبه‌رو یا اثر دودکش برای افزایش حس خنکی پوست.',
      designTipFa: 'قرار دادن بازشوهای ورودی در جبهه باد خنک تابستانی و بازشوهای خروجی بزرگ‌تر در سمت مقابل یا تراز بالاتر.',
    },
    {
      id: 'fan_forced_ventilation',
      number: 8,
      nameFa: 'تهویه با پنکه سقفی',
      nameEn: 'Fan-Forced Ventilation Cooling',
      category: 'passive',
      color: '#2dd4bf',
      hours: counts.fan_forced_ventilation,
      percent: pct(counts.fan_forced_ventilation),
      polygon: rectPoly(H, H + 3.5, 3.0, 16.0, P),
      descriptionFa: 'ایجاد سرعت هوای ۰.۵ تا ۱ متر بر ثانیه با پنکه سقفی کم‌مصرف، دمای آسایش را حدود ۳ درجه افزایش می‌دهد.',
      designTipFa: 'در فضاهای نشیمن و اتاق خواب‌ها، پنکه سقفی بار سرمایش مکانیکی را تا ۳۰٪ کاهش می‌دهد.',
    },
    {
      id: 'internal_heat_gain',
      number: 9,
      nameFa: 'گرمایش از منابع داخلی',
      nameEn: 'Internal Heat Gain',
      category: 'passive',
      color: '#fb923c',
      hours: counts.internal_heat_gain,
      percent: pct(counts.internal_heat_gain),
      polygon: rectPoly(L - 7.2, L, 1.5, 12.0, P),
      descriptionFa: 'گرمای تولیدشده توسط ساکنین، روشنایی و تجهیزات در یک پوسته عایق‌بندی‌شده، بخش بزرگی از ساعات خنک را جبران می‌کند.',
      designTipFa: 'هوابندی دقیق (کاهش نفوذ هوا) و عایق حرارتی پیوسته برای حفظ گرمای داخلی.',
    },
    {
      id: 'passive_solar_low_mass',
      number: 10,
      nameFa: 'گرمایش خورشیدی غیرفعال (جرم کم)',
      nameEn: 'Passive Solar Direct Gain Low Mass',
      category: 'passive',
      color: '#f97316',
      hours: counts.passive_solar_low_mass,
      percent: pct(counts.passive_solar_low_mass),
      polygon: rectPoly(L - 10.5, L - 7.2, 1.0, 11.5, P),
      descriptionFa: 'جذب مستقیم تابش کم‌زاویه خورشید زمستانی از پنجره‌های جنوبی در ساعات روز.',
      designTipFa: 'گسترش بازشوهای شیشه‌ای با ضریب جذب خورشیدی مناسب (SHGC بالا) در جبهه جنوبی.',
    },
    {
      id: 'passive_solar_high_mass',
      number: 11,
      nameFa: 'گرمایش خورشیدی غیرفعال (جرم زیاد)',
      nameEn: 'Passive Solar Direct Gain High Mass',
      category: 'passive',
      color: '#ea580c',
      hours: counts.passive_solar_high_mass,
      percent: pct(counts.passive_solar_high_mass),
      polygon: rectPoly(L - 13.5, L - 7.2, 1.0, 11.0, P),
      descriptionFa: 'ذخیره گرمای خورشید زمستانی در کف سنگی/بتنی یا دیوار ترومب و آزادسازی تدریجی آن در شب.',
      designTipFa: 'استفاده از کف‌سازی تیره و سنگین (سنگ یا سرامیک بدون فرش ضخیم) در عمق ۲ متری پنجره جنوبی.',
    },
    {
      id: 'wind_protection',
      number: 12,
      nameFa: 'محافظت از باد در فضاهای باز',
      nameEn: 'Wind Protection of Outdoor Spaces',
      category: 'passive',
      color: '#64748b',
      hours: counts.wind_protection,
      percent: pct(counts.wind_protection),
      polygon: rectPoly(-10, L - 2, 0, 8, P),
      descriptionFa: 'ساعات سرد همراه با باد شدید که موجب اتلاف حرارتی بالا و ناراحتی در فضاهای نیمه‌باز می‌شود.',
      designTipFa: 'استفاده از درختان همیشه‌سبز، دیوار حائل یا چرخش ورودی ساختمان پشت به باد سرد زمستانی.',
    },
    {
      id: 'humidification',
      number: 13,
      nameFa: 'رطوبت‌زنی (Humidification)',
      nameEn: 'Humidification Only',
      category: 'active',
      color: '#38bdf8',
      hours: counts.humidification,
      percent: pct(counts.humidification),
      polygon: rectPoly(L, H, 0, 3.0, P),
      descriptionFa: 'ساعاتی با دمای مناسب اما خشکی شدید هوا (رطوبت نسبی زیر ۲۰٪).',
      designTipFa: 'استفاده از گیاهان آپارتمانی یا رطوبت‌ساز موضعی در فصول خشک.',
    },
    {
      id: 'dehumidification',
      number: 14,
      nameFa: 'رطوبت‌زدایی (Dehumidification)',
      nameEn: 'Dehumidification Only',
      category: 'active',
      color: '#0284c7',
      hours: counts.dehumidification,
      percent: pct(counts.dehumidification),
      polygon: rectPoly(L, H, baseBounds.maxW, 24, P),
      descriptionFa: 'ساعاتی با دمای قابل قبول اما رطوبت شرجی بیش از حد.',
      designTipFa: 'استفاده از تهویه پیوسته و سیستم‌های رطوبت‌گیر مکانیکی در ماه‌های شرجی.',
    },
    {
      id: 'mechanical_cooling',
      number: 15,
      nameFa: 'سرمایش مکانیکی (تهویه مطبوع)',
      nameEn: 'Cooling, Add Dehumidification if Needed',
      category: 'active',
      color: '#ef4444',
      hours: baselineEval.remainingMechCoolHours,
      percent: baselineEval.remainingMechCoolPct,
      polygon: rectPoly(H + 10, 50, 11.0, 28.0, P),
      descriptionFa: 'ساعات گرمای شدید یا شرجی که با راهبردهای انتخاب‌شده پوشش داده نشده و نیازمند سرمایش مکانیکی است.',
      designTipFa: 'کاهش بار برودتی با سایه‌بان کامل، شیشه Low-E با SHGC پایین و رنگ روشن سقف (Cool Roof).',
    },
    {
      id: 'mechanical_heating',
      number: 16,
      nameFa: 'گرمایش مکانیکی',
      nameEn: 'Heating, Add Humidification if Needed',
      category: 'active',
      color: '#3b82f6',
      hours: baselineEval.remainingMechHeatHours,
      percent: baselineEval.remainingMechHeatPct,
      polygon: rectPoly(-15, L - 13.5, 0, 8.0, P),
      descriptionFa: 'ساعات سرمای شدید زمستانی که فراتر از ظرفیت گرمایش خورشیدی غیرفعال است.',
      designTipFa: 'پوسته فشرده، پنجره سه‌جداره/دوجداره آرگون، عایق حرارتی سقف و دیوارها و سیستم گرمایش با راندمان بالا.',
    },
  ];

  // 6. Optimal Form Orientation (Solar + Wind!) & Facade Shading Profiles
  const orientation = computeOptimalOrientation(
    records,
    solarPositions,
    location,
    baseBounds.lowC,
    nominalHighC,
    aspectRatio,
    summerCoolWind?.azimuthDeg,
    winterColdWind?.azimuthDeg,
    summerCoolWind?.labelFa,
    winterColdWind?.labelFa
  );

  const facadeShading = computeFacadeShadingProfiles(
    records,
    solarPositions,
    location,
    baseBounds.lowC + 3.5,
    baseBounds.lowC
  );

  const summary: ClimateSummaryKPIs = {
    annualMeanTempC,
    annualMinTempC: Number(minTemp.toFixed(1)),
    annualMaxTempC: Number(maxTemp.toFixed(1)),
    summerMeanMaxC,
    winterMeanMinC,
    meanDiurnalSwingC,
    annualMeanRH,
    annualGhiKwhM2: Math.round(sumGhi / 1000),
    annualDniKwhM2: Math.round(sumDni / 1000),
    meanWindSpeedMs: Number((sumWind / totalHours).toFixed(1)),
    hdd18: Math.round(hdd18Sum),
    cdd18: Math.round(cdd18Sum),
    cdd24: Math.round(cdd24Sum),
    frostHours,
    extremeHotHours,
    comfortHoursCount: baselineEval.comfortHours,
    comfortPercent: baselineEval.comfortPct,
    passiveAchievablePercent: baselineEval.passiveUnionPct,
    activeRequiredPercent: baselineEval.activeRequiredPct,
    dominantPrevailingWindFa: dominantWind?.labelFa ?? 'نامشخص',
    summerCoolingWindFa: summerCoolWind?.labelFa ?? 'نامشخص',
    winterColdWindFa: winterColdWind?.labelFa ?? 'نامشخص',
    koppenCode,
    koppenNameFa,
    iranClimateZoneFa: iranZoneFa,
    comfortRangeC: [baseBounds.lowC, nominalHighC],
  };

  const recommendations = buildArchitecturalRecommendations(
    location.cityFa || location.city,
    summary,
    strategies,
    orientation,
    facadeShading
  );

  const topPassive = [...strategies]
    .filter((s) => s.category === 'passive' && s.id !== 'sun_shading' && s.id !== 'wind_protection')
    .sort((a, b) => b.percent - a.percent)
    .slice(0, 3);

  const southProfile = facadeShading.find((f) => f.key === 'S')!;
  const westProfile = facadeShading.find((f) => f.key === 'W')!;

  const executiveSummaryFa = `بر اساس تحلیل ۸٬۷۶۰ ساعته فایل EPW شهر «${location.cityFa || location.city}» (${koppenNameFa} — ${iranZoneFa})، میانگین دمای سالانه ${annualMeanTempC}°C (بازه ${summary.annualMinTempC}°C تا ${summary.annualMaxTempC}°C)، میانگین رطوبت نسبی ${annualMeanRH}% و نوسان دمای شبانه‌روزی ${meanDiurnalSwingC}°C است. در حالت طبیعی، ${summary.comfortPercent}% از ساعات سال در محدوده آسایش حرارتی قرار دارند؛ اما با به‌کارگیری بسته بهینه راهبردهای غیرفعال Climate Consultant 6.0 (به‌ویژه ${topPassive.map((s) => `«${s.nameFa}» (${s.percent}%)`).join('، ')}) می‌توان آسایش حرارتی را به ${summary.passiveAchievablePercent}% از کل سال رساند (نیاز مکانیکی باقیمانده: ${summary.activeRequiredPercent}%). جهت‌گیری بهینه خورشیدی فرم، «${orientation.rotationSummaryFa}» بوده که بار تابش ناخواسته تابستان را تا ${orientation.solarLoadReductionPct}% کاهش می‌دهد. برای نمای جنوبی، سایه‌بان افقی با زاویه برش ${southProfile.optimalVsaDeg}° (نسبت عمق به ارتفاع پنجره ${southProfile.recommendedOverhangDepthRatio}) و برای نمای غربی، سایه‌بان عمودی/لوور با حداقل سطح پنجره (${westProfile.recommendedWwrPct[0]} تا ${westProfile.recommendedWwrPct[1]}%) توصیه می‌شود.`;

  return {
    location,
    comfortModel,
    summary,
    strategies,
    hourlyMasks,
    bestSetStrategyIds,
    monthly,
    windRose: windSectors,
    orientation,
    facadeShading,
    hourlySamples,
    recommendations,
    executiveSummaryFa,
  };
}

function buildArchitecturalRecommendations(
  cityName: string,
  summary: ClimateSummaryKPIs,
  strategies: StrategyResult[],
  orientation: ClimateAnalysisResult['orientation'],
  facades: ClimateAnalysisResult['facadeShading']
): ArchitecturalRecommendation[] {
  const getS = (id: StrategyId) => strategies.find((s) => s.id === id)!;
  const south = facades.find((f) => f.key === 'S')!;
  const east = facades.find((f) => f.key === 'E')!;
  const west = facades.find((f) => f.key === 'W')!;
  const north = facades.find((f) => f.key === 'N')!;

  const isHotDominant = summary.cdd18 > summary.hdd18 * 1.1;
  const isColdDominant = summary.hdd18 > summary.cdd18 * 1.4;
  const isHumid = summary.annualMeanRH >= 60;
  const highDiurnal = summary.meanDiurnalSwingC >= 11;

  const recs: ArchitecturalRecommendation[] = [];

  recs.push({
    id: 'rec-orientation',
    category: 'orientation',
    priority: 'critical',
    titleFa: 'چرخش بهینه فرم و استقرار پلان (Form Orientation)',
    metricBadge:
      orientation.bestRotationFromSouthDeg === 0
        ? 'آزیموت ۱۸۰° (جنوب واقعی)'
        : `${Math.abs(orientation.bestRotationFromSouthDeg)}° ${orientation.bestRotationFromSouthDeg > 0 ? 'شرق از جنوب' : 'غرب از جنوب'}`,
    summaryFa: `در اقلیم ${cityName}، بهترین جهت‌گیری خورشیدی نمای اصلی «${orientation.rotationSummaryFa}» است که نسبت به بدترین جهت‌گیری، بار حرارتی ناخواسته تابستان را ${orientation.solarLoadReductionPct}% کاهش می‌دهد.`,
    bulletsFa: [
      `امتداد محور طولی ساختمان: ${orientation.recommendedPlanAxisFa}.`,
      `نسبت طول به عرض پیشنهادی پلان (Aspect Ratio): بین ۱:${orientation.recommendedAspectRatioRange[0]} تا ۱:${orientation.recommendedAspectRatioRange[1]} تا سطح نماهای بحرانی شرق و غرب به حداقل برسد.`,
      `فضاهای اصلی زندگی/کار (نشیمن، اتاق خواب اصلی) در جبهه جنوبی–جنوب‌شرقی و فضاهای خدماتی (سرویس، انباری، راه‌پله) به‌عنوان منطقه حائل حرارتی در جبهه غربی یا شمالی جانمایی شوند.`,
      orientation.windAlignmentNoteFa,
    ],
  });

  const sampleWinH = 1.8;
  const southDepthCm = Math.round(sampleWinH * south.recommendedOverhangDepthRatio * 100);
  const westFinCm = Math.round(1.5 * west.recommendedFinDepthRatio * 100);

  recs.push({
    id: 'rec-shading',
    category: 'shading',
    priority: 'critical',
    titleFa: 'زاویه، طول و هندسه سایه‌بان‌ها (Shading Geometry)',
    metricBadge: `زاویه برش جنوب: ${south.optimalVsaDeg}° | نسبت عمق: ${south.recommendedOverhangDepthRatio}`,
    summaryFa: `در این شهر ${getS('sun_shading').hours} ساعت (${getS('sun_shading').percent}% سال) نیاز به سایه‌اندازی پنجره‌ها وجود دارد. سایه‌بان افقی نمای جنوبی با زاویه برش ${south.optimalVsaDeg}° تا ${south.overheatedBlockedPct}% تابش مزاحم تابستان را مسدود کرده و ${south.winterAdmittedPct}% آفتاب مفید زمستان را عبور می‌دهد.`,
    bulletsFa: [
      `نمای جنوبی (S): ${south.recommendedDeviceFa} — برای یک پنجره استاندارد با ارتفاع ۱.۸ متر، عمق سایه‌بان افقی حدود ${southDepthCm} سانتی‌متر و امتداد جانبی از هر طرف حداقل ${Math.round(southDepthCm * 0.45)} سانتی‌متر توصیه می‌شود.`,
      `نمای غربی (W — بحرانی‌ترین جبهه تابستان با ${west.overheatedRadKwhM2} kWh/m² تابش داغ): ${west.recommendedDeviceFa}. برای پنجره به عرض ۱.۵ متر، تیغه یا لوور عمودی با عمق حدود ${westFinCm} سانتی‌متر (یا شیدر بیرونی متحرک) ضروری است.`,
      `نمای شرقی (E): ${east.recommendedDeviceFa} (زاویه برش ${east.optimalVsaDeg}°)، جهت مهار تابش کم‌زاویه صبحگاهی تابستان.`,
      `نسبت پنجره به دیوار (WWR) پیشنهادی: جنوب ${south.recommendedWwrPct[0]}–${south.recommendedWwrPct[1]}% | شمال ${north.recommendedWwrPct[0]}–${north.recommendedWwrPct[1]}% | شرق ${east.recommendedWwrPct[0]}–${east.recommendedWwrPct[1]}% | غرب ${west.recommendedWwrPct[0]}–${west.recommendedWwrPct[1]}%.`,
    ],
  });

  recs.push({
    id: 'rec-massing',
    category: 'massing',
    priority: 'high',
    titleFa: 'فرم حجمی، فشردگی و نسبت سطح به حجم (S/V Ratio)',
    metricBadge: isColdDominant
      ? 'فرم فشرده (S/V حداقل)'
      : isHumid && isHotDominant
      ? 'فرم کشیده و متخلخل'
      : 'فرم نیمه‌فشرده / حیاط مرکزی',
    summaryFa: isColdDominant
      ? `به دلیل غلبه نیاز گرمایشی (HDD18 = ${summary.hdd18})، کاهش نسبت سطح خارجی به حجم ساختمان (S/V) کلیدی‌ترین راهبرد صرفه‌جویی انرژی است.`
      : isHumid && isHotDominant
      ? `در اقلیم گرم و مرطوب (${summary.annualMeanRH}% رطوبت)، فرم باید کشیده، کم‌عمق و متخلخل با فضاهای نیمه‌باز (ایوان/بالکن عمیق) برای عبور حداکثری باد باشد.`
      : `به دلیل اختلاف دمای شبانه‌روزی ${summary.meanDiurnalSwingC}°C و تابش شدید (${summary.annualGhiKwhM2} kWh/m²)، فرم درونگرا یا نیمه‌فشرده با فضاهای سایه‌دار (حیاط مرکزی، ایوان، سایه‌سار) بهترین عملکرد را دارد.`,
    bulletsFa: isColdDominant
      ? [
          'پرهیز از شکستگی‌های زیاد در حجم و کنسول‌های غیرضروری که سطح تبادل حرارتی با هوای سرد را افزایش می‌دهند.',
          'ایجاد فضای ورودی دودرب (هشتی / Vestibule) جهت جلوگیری از هجوم هوای سرد هنگام باز شدن درب اصلی.',
          'استفاده از بام شیب‌دار یا بام تخت با عایق حرارتی ضخیم و پیش‌بینی بار برف.',
        ]
      : isHumid
      ? [
          'طراحی پلان یک‌ردیفه (Single-banked) تا تمام فضاها امکان تهویه متقابل (کوران از دو سمت) داشته باشند.',
          'اجرای ایوان‌های سرتاسری و بام دوجداره سایه‌دار (Double Roof) با فضای تهویه در زیر سقف برای دفع تابش خورشید.',
          'بالا بردن تراز کف طبقه همکف از سطح زمین برای کاهش رطوبت و افزایش جریان هوا.',
        ]
      : [
          'استفاده از حیاط مرکزی سایه‌دار یا نیم‌حیاط برای ایجاد میکروکلیمای خنک و پناه در برابر بادهای گرم و گردوغبار.',
          'گروه‌بندی فضاهای ساختمان به‌صورت فشرده تا سطوح دیوارهای رو به شرق و غرب در مجاورت همسایگان یا در سایه خود فرم قرار گیرند.',
          'توصیه به ارتفاع سقف متعادل (۳.۰ تا ۳.۴ متر) برای لایه‌بندی هوای گرم در بخش بالایی فضا و خروج از بازشوهای سقفی.',
        ],
  });

  const thermalMassPct = Math.max(
    getS('high_thermal_mass').percent,
    getS('high_thermal_mass_night_flush').percent,
    getS('passive_solar_high_mass').percent
  );

  recs.push({
    id: 'rec-envelope',
    category: 'envelope',
    priority: 'high',
    titleFa: 'جرم حرارتی، عایق‌کاری و مشخصات پوسته و شیشه',
    metricBadge: highDiurnal
      ? `جرم حرارتی بالا (نوسان ${summary.meanDiurnalSwingC}°C)`
      : `عایق‌کاری پوسته سبک/متعادل`,
    summaryFa: highDiurnal
      ? `اختلاف دمای روز و شب در ${cityName} برابر ${summary.meanDiurnalSwingC}°C است؛ بنابراین جرم حرارتی بالا با تهویه شبانه می‌تواند تا ${thermalMassPct}% از ساعات سال را به آسایش برساند.`
      : `نوسان دمای شبانه‌روزی (${summary.meanDiurnalSwingC}°C) محدود است؛ لذا اولویت اصلی به‌جای جرم حرارتی سنگین، عایق‌کاری حرارتی، سایه‌اندازی کامل و تهویه است.`,
    bulletsFa: [
      `ضریب انتقال حرارت (U-Value) پیشنهادی: دیوار خارجی ≤ ${isColdDominant ? '۰.۳۵' : '۰.۵۰'} W/m²K، بام ≤ ${isColdDominant ? '۰.۲۵' : '۰.۳۵'} W/m²K، پنجره ≤ ${isColdDominant ? '۱.۶' : '۲.۲'} W/m²K.`,
      `ضریب جذب خورشیدی شیشه (SHGC): در جبهه جنوبی ${isColdDominant ? 'بالا (۰.۵۵ تا ۰.۶۵ برای جذب آفتاب زمستان)' : 'متوسط (۰.۳۵ تا ۰.۴۵)'} و در جبهه‌های شرق و غرب بسیار پایین (۰.۲۵ تا ۰.۳۲ با پوشش Low-E).`,
      `رنگ و ضریب بازتاب (Albedo) نما و بام: ${isHotDominant ? 'رنگ‌های بسیار روشن و بازتابنده (Albedo ≥ 0.75) در بام و نما برای کاهش دمای سطحی تا ۱۵ درجه' : 'رنگ‌های متوسط در نما و عایق‌کاری کامل بام جهت حفظ گرما در زمستان'}.`,
      highDiurnal
        ? 'لایه عایق حرارتی حتماً در جداره بیرونی دیوار (Exterior Insulation) اجرا شود تا جرم حرارتی آجر/بتن در سمت داخل فضا قرار گیرد.'
        : 'از مصالح کم‌جرم‌تر در فضاهای خواب استفاده کنید تا شب‌ها سریع‌تر خنک شوند.',
    ],
  });

  const evapPct = Math.max(
    getS('direct_evaporative').percent,
    getS('two_stage_evaporative').percent
  );
  const natVentPct = getS('natural_ventilation').percent;
  const passiveSolarPct = Math.max(
    getS('passive_solar_low_mass').percent,
    getS('passive_solar_high_mass').percent
  );

  recs.push({
    id: 'rec-passive',
    category: 'passive_systems',
    priority: 'high',
    titleFa: 'راهبردهای سرمایش و گرمایش غیرفعال و تهویه طبیعی',
    metricBadge: `پتانسیل بسته بهینه: ${summary.passiveAchievablePercent}% سال`,
    summaryFa: `با ترکیب هوشمند بسته بهینه راهبردهای غیرفعال، نیاز به تاسیسات مکانیکی تنها به ${summary.activeRequiredPercent}% از ساعات سال محدود می‌شود.`,
    bulletsFa: [
      evapPct >= 6
        ? `سرمایش تبخیری بسیار کارآمد است (مستقیم ${getS('direct_evaporative').percent}% / دو مرحله‌ای ${getS('two_stage_evaporative').percent}%): استفاده از سیستم تبخیری یا کولر آبی با پد سلولزی در سایه و کانال زمین انرژی سرمایش را به شدت کم می‌کند.`
        : `به دلیل رطوبت بالا یا خنکی هوا، سرمایش تبخیری سهم بالایی ندارد (${evapPct}%)؛ تمرکز بر تهویه و رطوبت‌زدایی باشد.`,
      `تهویه طبیعی و کوران (${natVentPct}% سال): ورودی هوا را در سمت باد مطلوب تابستانی («${summary.summerCoolingWindFa}») و خروجی هوا را در جبهه مقابل یا به‌صورت بادگیر/نورگیر سقفی بازشو طراحی کنید.`,
      passiveSolarPct >= 5
        ? `گرمایش خورشیدی غیرفعال (${passiveSolarPct}% سال): آفتابگیر جنوبی (Sunspace) یا کف سنگین آفتاب‌خور در مجاورت پنجره‌های جنوبی، گرمایش رایگان زمستانی فراهم می‌کند.`
        : `در این اقلیم نیاز به گرمایش خورشیدی غیرفعال پایین (${passiveSolarPct}%) بوده و اولویت با کنترل تابش است.`,
      `محافظت در برابر باد سرد زمستانی از سمت «${summary.winterColdWindFa}» با کاشت درختان سوزنی‌برگ یا کاهش بازشوها در این جبهه.`,
    ],
  });

  recs.push({
    id: 'rec-microclimate',
    category: 'microclimate',
    priority: 'recommended',
    titleFa: 'طراحی محوطه، پوشش گیاهی و میکروکلیما',
    metricBadge: `تابش سالانه: ${summary.annualGhiKwhM2} kWh/m²`,
    summaryFa: `طراحی هوشمند محوطه پیرامون ساختمان می‌تواند دمای هوای اطراف نما را ۳ تا ۶ درجه سانتی‌گراد تعدیل کرده و کارایی سایه‌بان‌ها را تکمیل کند.`,
    bulletsFa: [
      'در جبهه جنوبی و جنوب‌غربی، کاشت درختان برگ‌ریز (Deciduous مثل چنار، توت، افرا) که در تابستان سایه کامل ایجاد کرده و در زمستان با ریزش برگ اجازه ورود آفتاب را می‌دهند.',
      `در جبهه باد سرد زمستانی («${summary.winterColdWindFa}»)، کاشت ردیف درختان همیشه‌سبز (مثل سرو و کاج) به‌عنوان بادشکن طبیعی.`,
      !isHumid
        ? 'ایجاد حوضچه، آب‌نما یا مه‌پاش در مسیر باد غالب تابستانی برای پیش‌سرمایش تبخیری هوا قبل از ورود به ساختمان.'
        : 'پرهیز از سطوح آبی وسیع در مجاورت پنجره‌ها جهت جلوگیری از افزایش رطوبت شرجی؛ استفاده از سطوح نفوذپذیر و سایه‌بان‌های مشبک.',
      'پرهیز از آسفالت و سنگ‌فرش تیره در محوطه (کاهش اثر جزیره گرمایی) و استفاده از کف‌سازی روشن و نیمه‌نفوذپذیر.',
    ],
  });

  return recs;
}
