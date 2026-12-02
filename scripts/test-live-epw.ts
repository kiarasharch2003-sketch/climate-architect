import assert from 'node:assert/strict';
import { loadStationEpw, searchStations } from '../server/epwFinder.ts';
import { analyzeEpwClimate, evaluateSelectedStrategies } from '../shared/climateEngine.ts';
import { calculateWindowShading, computeSolarPosition } from '../shared/solarGeometry.ts';

async function verifyCity(cityQuery: string, expectedLat: number) {
  const { results, onlineCatalogSize } = await searchStations(cityQuery);
  assert(results.length > 0, `No stations found for ${cityQuery}`);
  const top = results[0];
  console.log(
    `\n>>> Searching "${cityQuery}" (Catalog=${onlineCatalogSize}) -> Top: [${top.source}] ${top.nameFa || top.name}`
  );

  const epw = await loadStationEpw(top.id, top.epwUrl, cityQuery);
  assert.equal(epw.location.dataOrigin, 'live-epw', `${cityQuery} must load a REAL live EPW`);
  assert(epw.records.length >= 8760, `${cityQuery} must have >= 8760 hourly records`);
  assert(
    Math.abs(epw.location.latitude - expectedLat) < 1.5,
    `${cityQuery} latitude mismatch! got ${epw.location.latitude}, expected ~${expectedLat}`
  );

  // Test both California Energy Code and ASHRAE 55-2004 (slanted ET*, no 80% RH cap)
  const cali = analyzeEpwClimate(epw, 'california_2013', 1.6);
  const ashrae = analyzeEpwClimate(epw, 'ashrae55_2004', 1.6);

  // Test live interactive strategy toggle: with Best Set vs with Two-Stage Evap added vs Comfort-only
  const evalBest = evaluateSelectedStrategies(cali.hourlyMasks, new Set(cali.bestSetStrategyIds));
  const evalOnlyComfort = evaluateSelectedStrategies(cali.hourlyMasks, new Set(['comfort']));
  const evalWith2Stage = evaluateSelectedStrategies(
    cali.hourlyMasks,
    new Set([...cali.bestSetStrategyIds, 'two_stage_evaporative'])
  );

  assert(evalBest.passiveUnionPct >= evalOnlyComfort.passiveUnionPct);
  assert(evalWith2Stage.passiveUnionPct >= evalBest.passiveUnionPct);

  const solarPositions = epw.records.map((r) =>
    computeSolarPosition(
      r.month,
      r.day,
      r.hour,
      epw.location.latitude,
      epw.location.longitude,
      epw.location.timezone
    )
  );
  const southShade = calculateWindowShading(
    { facadeAzimuthDeg: 180, windowHeightM: 1.8, windowWidthM: 2.0, headGapM: 0.2 },
    epw.records,
    solarPositions,
    epw.location
  );
  const westShade = calculateWindowShading(
    { facadeAzimuthDeg: 270, windowHeightM: 1.8, windowWidthM: 2.0, headGapM: 0.2 },
    epw.records,
    solarPositions,
    epw.location
  );

  console.log(
    `    Source=${epw.location.source} | Lat=${epw.location.latitude.toFixed(2)}, Elev=${epw.location.elevation}m`
  );
  console.log(
    `    Temp: Mean=${cali.summary.annualMeanTempC}°C (${cali.summary.annualMinTempC}..${cali.summary.annualMaxTempC}°C) | RH=${cali.summary.annualMeanRH}% | Swing=${cali.summary.meanDiurnalSwingC}°C`
  );
  console.log(
    `    Zone="${cali.summary.iranClimateZoneFa}" | Koppen=${cali.summary.koppenCode}`
  );
  console.log(
    `    Comfort(Cali)=${cali.summary.comfortPercent}% | Comfort(ASHRAE55)=${ashrae.summary.comfortPercent}%`
  );
  console.log(
    `    BestSet Passive=${evalBest.passiveUnionPct}% (MechCool=${evalBest.remainingMechCoolPct}%, MechHeat=${evalBest.remainingMechHeatPct}%) | +2StageEvap=${evalWith2Stage.passiveUnionPct}%`
  );
  console.log(
    `    Orientation: Solar=${cali.orientation.bestMainFacadeAzimuthDeg}°, Combined(Solar+Wind)=${cali.orientation.bestCombinedAzimuthDeg}°`
  );
  console.log(
    `    South Shading: VSA=${southShade.optimalVsaDeg}°, Depth=${Math.round(southShade.recommendedOverhangDepthM * 100)}cm (PeakSun=${southShade.criticalSummerVsaDeg}°)`
  );
  console.log(
    `    West Shading:  VSA=${westShade.optimalVsaDeg}°, Fin=${Math.round(westShade.recommendedFinDepthM * 100)}cm (PeakSun=${westShade.criticalSummerVsaDeg}°, ${westShade.criticalSummerHourLabelFa})`
  );
}

async function main() {
  const cities: Array<[string, number]> = [
    ['تهران', 35.69],
    ['یزد', 31.9],
    ['رشت', 37.3],
    ['تبریز', 38.1],
    ['بندرعباس', 27.2],
    ['London', 51.5],
  ];
  for (const [city, lat] of cities) {
    await verifyCity(city, lat);
  }
  console.log('\nALL LIVE REAL-EPW VERIFICATION TESTS PASSED 100%!');
}

main().catch((err) => {
  console.error('LIVE EPW TEST FAILED:', err);
  process.exit(1);
});
