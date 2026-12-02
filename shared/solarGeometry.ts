import type {
  EpwHourlyRecord,
  EpwLocation,
  FacadeShadingProfile,
  OrientationAnalysis,
  OrientationScorePoint,
  ShadingCalculationInput,
  ShadingCalculationOutput,
} from './types.ts';

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

const MONTH_START_DOY = [0, 0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

export interface SolarPosition {
  altitudeDeg: number; // -90..90
  azimuthDeg: number; // 0=N, 90=E, 180=S, 270=W
  dayOfYear: number;
}

export function dayOfYear(month: number, day: number): number {
  const m = Math.max(1, Math.min(12, month));
  return Math.min(365, MONTH_START_DOY[m] + day);
}

/**
 * Wrap angle difference into [-180, 180]
 */
export function wrapAngle180(deg: number): number {
  let d = (((deg + 180) % 360) + 360) % 360 - 180;
  if (d === -180) d = 180;
  return d;
}

/**
 * High-precision solar position using Spencer (1971) declination & EoT equations.
 * Matches EnergyPlus / Climate Consultant 6.0 Sun Path charts.
 */
export function computeSolarPosition(
  month: number,
  day: number,
  hour: number, // EPW hour 1..24 (midpoint = hour - 0.5)
  latitudeDeg: number,
  longitudeDeg: number,
  timezoneOffsetHours: number
): SolarPosition {
  const n = dayOfYear(month, day);
  const B = ((2 * Math.PI) / 365) * (n - 1);

  // Declination (radians) - Spencer (1971)
  const decl =
    0.006918 -
    0.399912 * Math.cos(B) +
    0.070257 * Math.sin(B) -
    0.006758 * Math.cos(2 * B) +
    0.000907 * Math.sin(2 * B) -
    0.002697 * Math.cos(3 * B) +
    0.00148 * Math.sin(3 * B);

  // Equation of time (minutes)
  const eot =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(B) -
      0.032077 * Math.sin(B) -
      0.014615 * Math.cos(2 * B) -
      0.040849 * Math.sin(2 * B));

  // Local standard meridian
  const lstm = 15 * timezoneOffsetHours;
  const timeCorrectionMin = 4 * (longitudeDeg - lstm) + eot;
  const solarTimeHours = hour - 0.5 + timeCorrectionMin / 60;
  const hourAngleDeg = 15 * (solarTimeHours - 12);
  const omega = hourAngleDeg * DEG;
  const lat = latitudeDeg * DEG;

  const sinAlt = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(omega);
  const clampedSinAlt = Math.max(-1, Math.min(1, sinAlt));
  const alt = Math.asin(clampedSinAlt);

  const cosAlt = Math.max(1e-6, Math.cos(alt));
  const cosAzRaw =
    (Math.sin(decl) - Math.sin(alt) * Math.sin(lat)) / (cosAlt * Math.max(1e-6, Math.cos(lat)));
  const cosAz = Math.max(-1, Math.min(1, cosAzRaw));
  let azDeg = Math.acos(cosAz) * RAD;
  if (hourAngleDeg > 0) {
    azDeg = 360 - azDeg;
  }

  return {
    altitudeDeg: alt * RAD,
    azimuthDeg: (azDeg + 360) % 360,
    dayOfYear: n,
  };
}

/**
 * Incident solar radiation (Wh/m2) on a vertical facade of azimuth facadeAzDeg
 */
export function computeVerticalSurfaceRadiation(
  solarAltDeg: number,
  solarAzDeg: number,
  facadeAzDeg: number,
  ghi: number,
  dni: number,
  dhi: number,
  albedo: number = 0.2
): { total: number; beam: number; diffuse: number; hsaDeg: number; vsaDeg: number | null } {
  if (solarAltDeg <= 0.5 || ghi <= 0) {
    return { total: 0, beam: 0, diffuse: 0, hsaDeg: 180, vsaDeg: null };
  }

  const hsa = wrapAngle180(solarAzDeg - facadeAzDeg);
  const absHsa = Math.abs(hsa);
  const diffuse = 0.5 * dhi + 0.5 * albedo * ghi;

  if (absHsa >= 89.5) {
    return { total: diffuse, beam: 0, diffuse, hsaDeg: hsa, vsaDeg: null };
  }

  const altRad = solarAltDeg * DEG;
  const hsaRad = hsa * DEG;
  const cosTheta = Math.max(0, Math.cos(altRad) * Math.cos(hsaRad));
  const beam = dni * cosTheta;

  // Vertical Shadow Angle (profile angle): tan(VSA) = tan(alt) / cos(HSA)
  const vsaRad = Math.atan(Math.tan(altRad) / Math.max(1e-4, Math.cos(hsaRad)));
  const vsaDeg = vsaRad * RAD;

  return {
    total: beam + diffuse,
    beam,
    diffuse,
    hsaDeg: hsa,
    vsaDeg,
  };
}

/**
 * Solstice noon solar altitudes for a given latitude
 */
export function solsticeNoonAltitudes(latitudeDeg: number): {
  summerNoonAltDeg: number;
  equinoxNoonAltDeg: number;
  winterNoonAltDeg: number;
} {
  const absLat = Math.abs(latitudeDeg);
  return {
    summerNoonAltDeg: Math.min(90, 90 - absLat + 23.45),
    equinoxNoonAltDeg: Math.min(90, 90 - absLat),
    winterNoonAltDeg: Math.max(0, 90 - absLat - 23.45),
  };
}

/**
 * Compute optimal building orientation (form rotation) across -90..+90 deg in 5-deg increments.
 * Computes BOTH Solar-Only optimality AND Combined (Solar + Prevailing Wind Cross-Ventilation & Shielding).
 */
export function computeOptimalOrientation(
  records: EpwHourlyRecord[],
  solarPositions: SolarPosition[],
  location: EpwLocation,
  comfortLowC: number,
  comfortHighC: number,
  aspectRatio: number = 1.6,
  summerWindAzDeg?: number,
  winterWindAzDeg?: number,
  summerWindLabelFa?: string,
  winterWindLabelFa?: string
): OrientationAnalysis {
  const isNorthern = location.latitude >= 0;
  const solarEquatorAz = isNorthern ? 180 : 0;

  const underheatedByAz = new Float64Array(72);
  const overheatedByAz = new Float64Array(72);

  let totalHeatingHours = 0;
  let totalCoolingHours = 0;

  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const sp = solarPositions[i];
    if (r.dryBulbC < comfortLowC) totalHeatingHours++;
    else if (r.dryBulbC > comfortHighC) totalCoolingHours++;

    if (sp.altitudeDeg <= 1 || r.globalHorizRad <= 5) continue;

    const isUnderheated = r.dryBulbC < comfortLowC;
    const isOverheated = r.dryBulbC > comfortHighC;
    if (!isUnderheated && !isOverheated) continue;

    const weight = isOverheated
      ? 1 + Math.min(2.5, (r.dryBulbC - comfortHighC) / 8)
      : 1 + Math.min(2.0, (comfortLowC - r.dryBulbC) / 10);

    for (let b = 0; b < 72; b++) {
      const az = b * 5;
      const rad = computeVerticalSurfaceRadiation(
        sp.altitudeDeg,
        sp.azimuthDeg,
        az,
        r.globalHorizRad,
        r.directNormalRad,
        r.diffuseHorizRad
      );
      if (isOverheated) {
        overheatedByAz[b] += (rad.total * weight) / 1000;
      } else {
        underheatedByAz[b] += (rad.total * weight) / 1000;
      }
    }
  }

  const heatRatio = totalHeatingHours / Math.max(1, totalHeatingHours + totalCoolingHours);
  const coolingPenaltyWeight = 1.45 - 0.55 * heatRatio;
  const heatingGainWeight = 0.55 + 0.65 * heatRatio;

  const rawScores: Array<{
    azimuthDeg: number;
    rotationFromSouthDeg: number;
    winterGain: number;
    summerLoad: number;
    rawSolarObj: number;
    windBonus: number;
  }> = [];

  for (let rot = -90; rot <= 90; rot += 5) {
    const mainAz = (solarEquatorAz - rot + 360) % 360;
    const backAz = (mainAz + 180) % 360;
    const leftAz = (mainAz + 90) % 360;
    const rightAz = (mainAz + 270) % 360;

    const iMain = Math.round(mainAz / 5) % 72;
    const iBack = Math.round(backAz / 5) % 72;
    const iLeft = Math.round(leftAz / 5) % 72;
    const iRight = Math.round(rightAz / 5) % 72;

    const wMain = aspectRatio * 1.35;
    const wBack = aspectRatio * 0.65;
    const wSide = 0.75;
    const wSum = wMain + wBack + 2 * wSide;

    const winterGain =
      (wMain * underheatedByAz[iMain] +
        wBack * underheatedByAz[iBack] +
        wSide * underheatedByAz[iLeft] +
        wSide * underheatedByAz[iRight]) /
      wSum;

    const summerLoad =
      (wMain * overheatedByAz[iMain] +
        wBack * overheatedByAz[iBack] +
        wSide * overheatedByAz[iLeft] +
        wSide * overheatedByAz[iRight]) /
      wSum;

    const rawSolarObj = heatingGainWeight * winterGain - coolingPenaltyWeight * summerLoad;

    // Wind cross-ventilation & cold wind shielding score (-1..+1):
    // Best cross-ventilation occurs when summer wind hits a long facade (mainAz or backAz) at 0°..45° incidence.
    // Best cold-wind protection occurs when winter wind hits a short facade (leftAz or rightAz) so exposed area is minimal.
    let windBonus = 0;
    if (summerWindAzDeg !== undefined) {
      const diffMain = Math.abs(wrapAngle180(summerWindAzDeg - mainAz));
      const diffBack = Math.abs(wrapAngle180(summerWindAzDeg - backAz));
      const minIncidence = Math.min(diffMain, diffBack); // 0..90°
      // Ideal 20..45° oblique cross-ventilation (per Givoni / Olgyay)
      const ventQuality = Math.cos(((minIncidence - 25) * Math.PI) / 180);
      windBonus += Math.max(0, ventQuality) * (1 - heatRatio * 0.6);
    }
    if (winterWindAzDeg !== undefined) {
      // Minimize exposure of long glazed facade to cold winter wind
      const diffColdMain = Math.abs(wrapAngle180(winterWindAzDeg - mainAz));
      const shieldQuality = diffColdMain > 65 ? 0.6 : -0.4;
      windBonus += shieldQuality * heatRatio;
    }

    rawScores.push({
      azimuthDeg: mainAz,
      rotationFromSouthDeg: rot,
      winterGain,
      summerLoad,
      rawSolarObj,
      windBonus,
    });
  }

  let minSolar = Infinity;
  let maxSolar = -Infinity;
  let bestSolar = rawScores[0];
  let worstSolar = rawScores[0];

  for (const s of rawScores) {
    if (s.rawSolarObj < minSolar) {
      minSolar = s.rawSolarObj;
      worstSolar = s;
    }
    if (s.rawSolarObj > maxSolar) {
      maxSolar = s.rawSolarObj;
      bestSolar = s;
    }
  }

  const solarSpan = Math.max(1e-4, maxSolar - minSolar);

  // Normalize wind bonus to 0..100 and combine (82% solar + 18% wind alignment)
  const minWind = Math.min(...rawScores.map((s) => s.windBonus));
  const maxWind = Math.max(...rawScores.map((s) => s.windBonus));
  const windSpan = Math.max(1e-4, maxWind - minWind);

  const combinedRaw = rawScores.map((s) => {
    const solarNorm = ((s.rawSolarObj - minSolar) / solarSpan) * 100;
    const windNorm = ((s.windBonus - minWind) / windSpan) * 100;
    return 0.82 * solarNorm + 0.18 * windNorm;
  });
  const minComb = Math.min(...combinedRaw);
  const maxComb = Math.max(...combinedRaw);
  const combSpan = Math.max(1e-4, maxComb - minComb);

  let bestCombIdx = 0;
  for (let i = 1; i < combinedRaw.length; i++) {
    if (combinedRaw[i] > combinedRaw[bestCombIdx]) bestCombIdx = i;
  }
  const bestComb = rawScores[bestCombIdx];

  const scores: OrientationScorePoint[] = rawScores.map((s, idx) => ({
    azimuthDeg: s.azimuthDeg,
    rotationFromSouthDeg: s.rotationFromSouthDeg,
    winterBeneficialKwhM2: Math.round(s.winterGain),
    summerOverheatedKwhM2: Math.round(s.summerLoad),
    netScore: Math.round(((s.rawSolarObj - minSolar) / solarSpan) * 100),
    combinedScore: Math.round(((combinedRaw[idx] - minComb) / combSpan) * 100),
  }));

  const solarLoadReductionPct =
    worstSolar.summerLoad > 0
      ? Math.max(0, Math.round(((worstSolar.summerLoad - bestSolar.summerLoad) / worstSolar.summerLoad) * 100))
      : 0;

  const formatRotSummary = (rotDeg: number, azDeg: number) => {
    const absRot = Math.abs(rotDeg);
    if (absRot <= 5) {
      return isNorthern
        ? 'رو به جنوب واقعی (انحراف ۰ تا ۵ درجه) — محور طولی شرقی-غربی'
        : 'رو به شمال واقعی (انحراف ۰ تا ۵ درجه) — محور طولی شرقی-غربی';
    }
    if (rotDeg > 0) {
      return `${absRot}° چرخش به سمت شرق از محور ${isNorthern ? 'جنوب' : 'شمال'} (آزیموت نمای اصلی ${azDeg}°)`;
    }
    return `${absRot}° چرخش به سمت غرب از محور ${isNorthern ? 'جنوب' : 'شمال'} (آزیموت نمای اصلی ${azDeg}°)`;
  };

  const rotationSummaryFa = formatRotSummary(bestSolar.rotationFromSouthDeg, bestSolar.azimuthDeg);
  const combinedRotationSummaryFa = formatRotSummary(bestComb.rotationFromSouthDeg, bestComb.azimuthDeg);

  const recommendedAspectRatioRange: [number, number] =
    heatRatio > 0.65
      ? [1.1, 1.35]
      : heatRatio < 0.3
      ? [1.5, 2.0]
      : [1.3, 1.7];

  const absRot = Math.abs(bestSolar.rotationFromSouthDeg);
  const recommendedPlanAxisFa =
    absRot <= 5
      ? 'کشیدگی پلان در امتداد شرقی–غربی (East-West) با بیشترین سطح بازشو در جبهه جنوبی'
      : bestSolar.rotationFromSouthDeg > 0
      ? `کشیدگی پلان با ${absRot}° چرخش پادساعتگرد نسبت به محور شرقی-غربی (نمای اصلی جنوب‌شرقی جهت جذب آفتاب صبح زمستان و پرهیز از گرمای شدید بعدازظهر غرب)`
      : `کشیدگی پلان با ${absRot}° چرخش ساعتگرد نسبت به محور شرقی-غربی (نمای اصلی جنوب‌غربی)`;

  const windAlignmentNoteFa =
    summerWindLabelFa && winterWindLabelFa
      ? `باد مطلوب تابستانی از سمت «${summerWindLabelFa}» و باد سرد زمستانی از سمت «${winterWindLabelFa}» می‌وزد. در حالت ترکیبی (خورشید + باد)، زاویه بهینه نمای اصلی ${bestComb.azimuthDeg}° پیشنهاد می‌شود.`
      : 'جهت بازشوهای تهویه طبیعی را متناسب با بادهای خنک فصلی تنظیم کنید.';

  return {
    aspectRatio,
    bestMainFacadeAzimuthDeg: bestSolar.azimuthDeg,
    bestRotationFromSouthDeg: bestSolar.rotationFromSouthDeg,
    bestCombinedAzimuthDeg: bestComb.azimuthDeg,
    bestCombinedRotationFromSouthDeg: bestComb.rotationFromSouthDeg,
    rotationSummaryFa,
    combinedRotationSummaryFa,
    bestScore: 100,
    worstAzimuthDeg: worstSolar.azimuthDeg,
    solarLoadReductionPct,
    recommendedAspectRatioRange,
    recommendedPlanAxisFa,
    windAlignmentNoteFa,
    scores,
  };
}

/**
 * Compute Climate Consultant-style Sun Shading profiles for all 8 cardinal/intercardinal facades
 */
export function computeFacadeShadingProfiles(
  records: EpwHourlyRecord[],
  solarPositions: SolarPosition[],
  location: EpwLocation,
  shadeTempThresholdC: number = 23.5,
  underheatTempThresholdC: number = 20.0
): FacadeShadingProfile[] {
  const { summerNoonAltDeg, winterNoonAltDeg } = solsticeNoonAltitudes(location.latitude);

  const facades: Array<{ key: FacadeShadingProfile['key']; az: number; labelFa: string }> = [
    { key: 'S', az: 180, labelFa: 'نمای جنوبی (South)' },
    { key: 'SE', az: 135, labelFa: 'نمای جنوب‌شرقی (SE)' },
    { key: 'SW', az: 225, labelFa: 'نمای جنوب‌غربی (SW)' },
    { key: 'E', az: 90, labelFa: 'نمای شرقی (East)' },
    { key: 'W', az: 270, labelFa: 'نمای غربی (West)' },
    { key: 'NE', az: 45, labelFa: 'نمای شمال‌شرقی (NE)' },
    { key: 'NW', az: 315, labelFa: 'نمای شمال‌غربی (NW)' },
    { key: 'N', az: 0, labelFa: 'نمای شمالی (North)' },
  ];

  return facades.map((f) => {
    let overheatedSunHours = 0;
    let underheatedSunHours = 0;
    let overheatedRadWh = 0;
    let underheatedRadWh = 0;
    let annualRadWh = 0;

    const beamEvents: Array<{ vsa: number; beam: number; overheated: boolean; underheated: boolean }> = [];

    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      const sp = solarPositions[i];
      if (sp.altitudeDeg <= 1 || r.globalHorizRad <= 5) continue;

      const rad = computeVerticalSurfaceRadiation(
        sp.altitudeDeg,
        sp.azimuthDeg,
        f.az,
        r.globalHorizRad,
        r.directNormalRad,
        r.diffuseHorizRad
      );
      annualRadWh += rad.total;

      const isOver = r.dryBulbC >= shadeTempThresholdC;
      const isUnder = r.dryBulbC < underheatTempThresholdC;

      if (isOver) overheatedRadWh += rad.total;
      if (isUnder) underheatedRadWh += rad.total;

      if (rad.beam > 25 && rad.vsaDeg !== null) {
        if (isOver) overheatedSunHours++;
        if (isUnder) underheatedSunHours++;
        beamEvents.push({
          vsa: rad.vsaDeg,
          beam: rad.beam,
          overheated: isOver,
          underheated: isUnder,
        });
      }
    }

    const totalOverBeam = beamEvents.reduce((s, e) => s + (e.overheated ? e.beam : 0), 0);
    const totalUnderBeam = beamEvents.reduce((s, e) => s + (e.underheated ? e.beam : 0), 0);

    let bestVsa = Math.max(30, Math.min(68, Math.round(90 - Math.abs(location.latitude) - 5)));
    let bestObjective = -Infinity;
    let bestOverBlocked = 0;
    let bestWinterAdmitted = 100;

    if (totalOverBeam > 0) {
      for (let vsaCand = 22; vsaCand <= 78; vsaCand += 1) {
        const dOverH = 1 / Math.tan(vsaCand * DEG);
        let blockedOver = 0;
        let blockedUnder = 0;

        for (const ev of beamEvents) {
          const shadedFrac = Math.max(0, Math.min(1, dOverH * Math.tan(ev.vsa * DEG)));
          if (ev.overheated) blockedOver += ev.beam * shadedFrac;
          if (ev.underheated) blockedUnder += ev.beam * shadedFrac;
        }

        const overFrac = blockedOver / Math.max(1, totalOverBeam);
        const underPenaltyFrac = totalUnderBeam > 0 ? blockedUnder / totalUnderBeam : 0;
        const depthPenalty = dOverH > 1.35 ? (dOverH - 1.35) * 0.25 : 0;
        const objective = overFrac * 1.15 - underPenaltyFrac * 0.55 - depthPenalty;

        if (objective > bestObjective) {
          bestObjective = objective;
          bestVsa = vsaCand;
          bestOverBlocked = overFrac * 100;
          bestWinterAdmitted = (1 - underPenaltyFrac) * 100;
        }
      }
    }

    const rawRatio = 1 / Math.tan(bestVsa * DEG);
    const recommendedOverhangDepthRatio = Number(Math.min(1.4, Math.max(0.25, rawRatio)).toFixed(2));

    let recommendedDeviceFa: string;
    let recommendedFinDepthRatio: number;
    let recommendedWwrPct: [number, number];

    if (f.key === 'S') {
      recommendedDeviceFa = 'سایه‌بان افقی ثابت (پیش‌آمدگی سقف یا کنسول افقی)';
      recommendedFinDepthRatio = 0.15;
      recommendedWwrPct = [35, 55];
    } else if (f.key === 'SE' || f.key === 'SW') {
      recommendedDeviceFa = 'سایه‌بان ترکیبی (افقی + تیغه عمودی یا باکس جعبه‌ای Egg-crate)';
      recommendedFinDepthRatio = 0.45;
      recommendedWwrPct = [20, 35];
    } else if (f.key === 'E' || f.key === 'W') {
      recommendedDeviceFa =
        f.key === 'W'
          ? 'لوور عمودی متحرک یا شیدر جعبه‌ای عمیق (حیاتی برای کنترل آفتاب مایل بعدازظهر)'
          : 'لوور عمودی (ترجیحاً متحرک) + سایه‌بان افقی مکمل';
      recommendedFinDepthRatio = 0.75;
      recommendedWwrPct = f.key === 'W' ? [10, 20] : [15, 25];
    } else if (f.key === 'N') {
      recommendedDeviceFa = 'سایه‌بان سبک یا تیغه عمودی کم‌عمق (کنترل تابش مایل اوایل صبح/غروب تابستان)';
      recommendedFinDepthRatio = 0.2;
      recommendedWwrPct = [20, 35];
    } else {
      recommendedDeviceFa = 'تیغه عمودی جانبی (Vertical Fin) به سمت شرق/غرب';
      recommendedFinDepthRatio = 0.45;
      recommendedWwrPct = [15, 25];
    }

    return {
      key: f.key,
      azimuthDeg: f.az,
      labelFa: f.labelFa,
      overheatedSunHours,
      underheatedSunHours,
      overheatedRadKwhM2: Math.round(overheatedRadWh / 1000),
      underheatedRadKwhM2: Math.round(underheatedRadWh / 1000),
      annualRadKwhM2: Math.round(annualRadWh / 1000),
      optimalVsaDeg: bestVsa,
      summerSolsticeNoonAltDeg: Number(summerNoonAltDeg.toFixed(1)),
      winterSolsticeNoonAltDeg: Number(winterNoonAltDeg.toFixed(1)),
      recommendedOverhangDepthRatio,
      recommendedFinDepthRatio,
      recommendedDeviceFa,
      overheatedBlockedPct: Math.round(bestOverBlocked),
      winterAdmittedPct: Math.round(bestWinterAdmitted),
      recommendedWwrPct,
    };
  });
}

/**
 * Live interactive Shading Calculator with TRUE facade-specific critical VSA & HSA angles
 */
export function calculateWindowShading(
  input: ShadingCalculationInput,
  records: EpwHourlyRecord[],
  solarPositions: SolarPosition[],
  location: EpwLocation,
  shadeTempThresholdC: number = 23.5,
  underheatTempThresholdC: number = 20.0
): ShadingCalculationOutput {
  const H = Math.max(0.3, input.windowHeightM);
  const W = Math.max(0.3, input.windowWidthM);
  const G = Math.max(0, input.headGapM);
  const az = ((input.facadeAzimuthDeg % 360) + 360) % 360;

  const { summerNoonAltDeg, winterNoonAltDeg } = solsticeNoonAltitudes(location.latitude);

  const events: Array<{
    vsa: number;
    hsa: number;
    absHsa: number;
    beam: number;
    hour: number;
    overheated: boolean;
    underheated: boolean;
  }> = [];

  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const sp = solarPositions[i];
    if (sp.altitudeDeg <= 1 || r.globalHorizRad <= 5) continue;

    const rad = computeVerticalSurfaceRadiation(
      sp.altitudeDeg,
      sp.azimuthDeg,
      az,
      r.globalHorizRad,
      r.directNormalRad,
      r.diffuseHorizRad
    );
    if (rad.beam > 20 && rad.vsaDeg !== null) {
      events.push({
        vsa: rad.vsaDeg,
        hsa: rad.hsaDeg,
        absHsa: Math.abs(rad.hsaDeg),
        beam: rad.beam,
        hour: r.hour,
        overheated: r.dryBulbC >= shadeTempThresholdC,
        underheated: r.dryBulbC < underheatTempThresholdC,
      });
    }
  }

  const totalOverBeam = events.reduce((s, e) => s + (e.overheated ? e.beam : 0), 0);
  const totalUnderBeam = events.reduce((s, e) => s + (e.underheated ? e.beam : 0), 0);

  // Compute beam-weighted representative summer & winter VSA / HSA for THIS exact facade!
  let sumOverVsa = 0;
  let sumOverHsa = 0;
  let sumOverHour = 0;
  let sumUnderVsa = 0;
  let sumUnderHour = 0;

  for (const ev of events) {
    if (ev.overheated) {
      sumOverVsa += ev.vsa * ev.beam;
      sumOverHsa += ev.hsa * ev.beam;
      sumOverHour += ev.hour * ev.beam;
    }
    if (ev.underheated) {
      sumUnderVsa += ev.vsa * ev.beam;
      sumUnderHour += ev.hour * ev.beam;
    }
  }

  const distFromSouth = Math.abs(wrapAngle180(az - 180));
  const distFromNorth = Math.abs(wrapAngle180(az - 0));
  const isEastWestDominant = distFromSouth > 55 && distFromNorth > 55;
  const isSouthish = distFromSouth <= 55;

  const criticalSummerVsaDeg =
    totalOverBeam > 0
      ? Number(Math.max(15, Math.min(86, sumOverVsa / totalOverBeam)).toFixed(1))
      : Number(summerNoonAltDeg.toFixed(1));
  const criticalWinterVsaDeg =
    totalUnderBeam > 0
      ? Number(Math.max(10, Math.min(72, sumUnderVsa / totalUnderBeam)).toFixed(1))
      : Number(winterNoonAltDeg.toFixed(1));
  const criticalSummerHsaDeg =
    totalOverBeam > 0
      ? Number((sumOverHsa / totalOverBeam).toFixed(1))
      : isEastWestDominant
      ? 35
      : 15;

  const peakSummerHr = totalOverBeam > 0 ? Math.round(sumOverHour / totalOverBeam) : 12;
  const peakWinterHr = totalUnderBeam > 0 ? Math.round(sumUnderHour / totalUnderBeam) : 12;

  const criticalSummerHourLabelFa = `اوج تابش داغ نما (~ساعت ${peakSummerHr}:۰۰)`;
  const criticalWinterHourLabelFa = `اوج آفتاب زمستان (~ساعت ${peakWinterHr}:۰۰)`;

  let optimalVsaDeg = Math.max(28, Math.min(68, Math.round(90 - Math.abs(location.latitude) - 5)));
  let bestScore = -Infinity;

  if (totalOverBeam > 0) {
    for (let cand = 22; cand <= 78; cand++) {
      const testDepth = (H + G) / Math.tan(cand * DEG);
      const ratio = testDepth / H;
      let bOver = 0;
      let bUnder = 0;
      for (const ev of events) {
        const shadowH = testDepth * Math.tan(ev.vsa * DEG) - G;
        const frac = Math.max(0, Math.min(1, shadowH / H));
        if (ev.overheated) bOver += ev.beam * frac;
        if (ev.underheated) bUnder += ev.beam * frac;
      }
      const overPct = bOver / totalOverBeam;
      const underLoss = totalUnderBeam > 0 ? bUnder / totalUnderBeam : 0;
      const depthPenalty = ratio > 1.4 ? (ratio - 1.4) * 0.28 : 0;
      const score = overPct * 1.18 - underLoss * 0.55 - depthPenalty;
      if (score > bestScore) {
        bestScore = score;
        optimalVsaDeg = cand;
      }
    }
  }

  const rawRecDepth = (H + G) / Math.tan(optimalVsaDeg * DEG);
  const recommendedOverhangDepthM = Number(Math.min(H * 1.5, Math.max(0.25, rawRecDepth)).toFixed(2));
  const recommendedSideExtensionM = Number(
    Math.min(1.2, Math.max(0.25, recommendedOverhangDepthM * 0.45)).toFixed(2)
  );

  const recommendedFinDepthM = Number(
    (isEastWestDominant
      ? Math.min(W * 0.85, Math.max(0.35, W * 0.55))
      : isSouthish
      ? W * 0.15
      : W * 0.35
    ).toFixed(2)
  );

  const recommendedLouverAngleDeg = isEastWestDominant ? 35 : isSouthish ? 20 : 30;

  const recommendedDeviceTypeFa = isSouthish
    ? distFromSouth <= 22
      ? 'سایه‌بان افقی ثابت (Horizontal Overhang)'
      : 'سایه‌بان افقی + تیغه عمودی جانبی (Egg-crate / جعبه‌ای)'
    : isEastWestDominant
    ? 'لوور عمودی متحرک یا سایه‌بان جعبه‌ای (Vertical Fins / Louvers)'
    : 'تیغه عمودی جانبی سبک (نمای شمالی نیاز به پیش‌آمدگی افقی عمیق ندارد)';

  const activeDepth =
    input.overhangDepthM !== undefined ? Math.max(0, input.overhangDepthM) : recommendedOverhangDepthM;
  const activeFin =
    input.finDepthM !== undefined
      ? Math.max(0, input.finDepthM)
      : isEastWestDominant
      ? recommendedFinDepthM
      : 0;

  const actualVsaDeg =
    activeDepth > 0.01 ? Number((Math.atan((H + G) / activeDepth) * RAD).toFixed(1)) : 90;

  let blockedOverBeam = 0;
  let blockedUnderBeam = 0;
  for (const ev of events) {
    const shadowH = activeDepth * Math.tan(ev.vsa * DEG) - G;
    const fOvh = Math.max(0, Math.min(1, shadowH / H));
    const fFin =
      activeFin > 0 ? Math.max(0, Math.min(1, (activeFin * Math.tan(ev.absHsa * DEG)) / W)) : 0;
    const fTot = 1 - (1 - fOvh) * (1 - fFin);
    if (ev.overheated) blockedOverBeam += ev.beam * fTot;
    if (ev.underheated) blockedUnderBeam += ev.beam * fTot;
  }

  const overheatedBlockedPct =
    totalOverBeam > 0 ? Math.round((blockedOverBeam / totalOverBeam) * 100) : 100;
  const winterAdmittedPct =
    totalUnderBeam > 0 ? Math.round(((totalUnderBeam - blockedUnderBeam) / totalUnderBeam) * 100) : 100;

  const summerNoonShadowHeightM = Number(
    Math.max(0, Math.min(H, activeDepth * Math.tan(criticalSummerVsaDeg * DEG) - G)).toFixed(2)
  );
  const winterShadow = Math.max(0, Math.min(H, activeDepth * Math.tan(criticalWinterVsaDeg * DEG) - G));
  const winterNoonSunlitHeightM = Number((H - winterShadow).toFixed(2));

  const notesFa: string[] = [];
  if (isSouthish) {
    notesFa.push(
      `در جبهه رو به جنوب (آزیموت ${az}°)، سایه‌بان افقی با عمق ${(recommendedOverhangDepthM * 100).toFixed(0)} سانتی‌متر و زاویه برش ${optimalVsaDeg}° بهترین تعادل بین مسدودسازی آفتاب تابستان و ورود آفتاب زمستان را ایجاد می‌کند.`
    );
    notesFa.push(
      `برای جلوگیری از نفوذ تابش مایل از کناره‌ها، سایه‌بان افقی را از هر طرف حداقل ${(recommendedSideExtensionM * 100).toFixed(0)} سانتی‌متر عریض‌تر از قاب پنجره اجرا کنید.`
    );
  } else if (isEastWestDominant) {
    notesFa.push(
      `در نماهای شرقی و غربی (آزیموت ${az}°)، اوج تابش داغ در ارتفاع کم خورشید (${criticalSummerVsaDeg}° در حدود ساعت ${peakSummerHr}:۰۰) رخ می‌دهد؛ بنابراین سایه‌بان افقی به‌تنهایی کافی نیست و استفاده از تیغه/لوور عمودی با عمق ${(recommendedFinDepthM * 100).toFixed(0)} سانتی‌متر یا شیدر بیرونی متحرک ضروری است.`
    );
  } else {
    notesFa.push(
      `نمای شمالی (آزیموت ${az}°) تابش مستقیم بسیار کمی دریافت می‌کند؛ تمرکز اصلی در این نما باید بر شیشه کم‌اتلاف (U-Value پایین) و تیغه عمودی سبک برای کنترل تابش مایل اول صبح/غروب تابستان باشد.`
    );
  }
  if (G > 0.1) {
    notesFa.push(
      `فاصله ${(G * 100).toFixed(0)} سانتی‌متری بین بالای پنجره تا زیر سایه‌بان (Head Gap) اجازه می‌دهد آفتاب کم‌زاویه زمستانی عمیق‌تر به داخل فضا نفوذ کند.`
    );
  }

  return {
    facadeAzimuthDeg: az,
    optimalVsaDeg,
    recommendedOverhangDepthM,
    recommendedSideExtensionM,
    recommendedFinDepthM,
    recommendedLouverAngleDeg,
    recommendedDeviceTypeFa,
    actualVsaDeg,
    overheatedBlockedPct,
    winterAdmittedPct,
    overheatedRadSavedKwhM2: Math.round(blockedOverBeam / 1000),
    summerNoonShadowHeightM,
    winterNoonSunlitHeightM,
    criticalSummerVsaDeg,
    criticalWinterVsaDeg,
    criticalSummerHsaDeg,
    criticalSummerHourLabelFa,
    criticalWinterHourLabelFa,
    isEastWestDominant,
    notesFa,
  };
}
