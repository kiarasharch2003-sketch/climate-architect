import assert from 'node:assert/strict';
import { CITY_DIRECTORY, generateReferenceEpw } from '../server/referenceClimates.ts';
import { parseEpw, serializeEpw } from '../shared/epwParser.ts';
import { analyzeEpwClimate } from '../shared/climateEngine.ts';
import { calculateWindowShading, computeSolarPosition } from '../shared/solarGeometry.ts';

function runTests() {
  const citiesToTest = ['Yazd', 'Tabriz', 'Rasht', 'Bandar Abbas', 'Tehran'];

  for (const cityName of citiesToTest) {
    const entry = CITY_DIRECTORY.find((c) => c.en === cityName);
    assert(entry, `City ${cityName} not found in directory`);

    // Test EPW serialization and round-trip parsing
    const generated = generateReferenceEpw(entry);
    assert.equal(generated.records.length, 8760, `${cityName} should have 8760 hourly records`);

    const epwText = serializeEpw(generated);
    const parsed = parseEpw(epwText, { cityFa: entry.fa });
    assert.equal(parsed.records.length, 8760, `${cityName} parsed EPW should have 8760 rows`);

    // Test Climate Consultant 6.0 engine
    const result = analyzeEpwClimate(parsed, 'california_2013', 1.6);
    assert.equal(result.strategies.length, 16, 'Must produce all 16 Climate Consultant strategies');
    assert.equal(result.monthly.length, 12, 'Must produce 12 monthly summaries');
    assert.equal(result.windRose.length, 16, 'Must produce 16 compass sectors');
    assert.equal(result.facadeShading.length, 8, 'Must produce 8 facade shading profiles');
    assert(result.recommendations.length >= 6, 'Must produce comprehensive Persian recommendations');

    const south = result.facadeShading.find((f) => f.key === 'S')!;
    const solarPositions = parsed.records.map((r) =>
      computeSolarPosition(
        r.month,
        r.day,
        r.hour,
        parsed.location.latitude,
        parsed.location.longitude,
        parsed.location.timezone
      )
    );
    const shading = calculateWindowShading(
      { facadeAzimuthDeg: 180, windowHeightM: 1.8, windowWidthM: 2.0, headGapM: 0.2 },
      parsed.records,
      solarPositions,
      parsed.location
    );

    assert(shading.recommendedOverhangDepthM > 0.2 && shading.recommendedOverhangDepthM < 3.0);
    assert(shading.optimalVsaDeg >= 22 && shading.optimalVsaDeg <= 78);

    const evap = result.strategies.find((s) => s.id === 'direct_evaporative')!;
    const nightFlush = result.strategies.find((s) => s.id === 'high_thermal_mass_night_flush')!;
    const mechCool = result.strategies.find((s) => s.id === 'mechanical_cooling')!;
    const mechHeat = result.strategies.find((s) => s.id === 'mechanical_heating')!;

    console.log(
      `[OK] ${entry.fa} (${cityName}): Zone="${result.summary.iranClimateZoneFa}", ` +
        `MeanT=${result.summary.annualMeanTempC}°C, RH=${result.summary.annualMeanRH}%, ` +
        `Comfort=${result.summary.comfortPercent}% -> Passive=${result.summary.passiveAchievablePercent}%, ` +
        `BestAz=${result.orientation.bestMainFacadeAzimuthDeg}°, ` +
        `SouthVSA=${south.optimalVsaDeg}° (Overhang=${Math.round(shading.recommendedOverhangDepthM * 100)}cm), ` +
        `Evap=${evap.percent}%, NightFlush=${nightFlush.percent}%, MechCool=${mechCool.percent}%, MechHeat=${mechHeat.percent}%`
    );
  }

  // Physical sanity checks across contrasting Iranian climates
  const yazd = analyzeEpwClimate(
    generateReferenceEpw(CITY_DIRECTORY.find((c) => c.en === 'Yazd')!),
    'california_2013'
  );
  const tabriz = analyzeEpwClimate(
    generateReferenceEpw(CITY_DIRECTORY.find((c) => c.en === 'Tabriz')!),
    'california_2013'
  );
  const bandar = analyzeEpwClimate(
    generateReferenceEpw(CITY_DIRECTORY.find((c) => c.en === 'Bandar Abbas')!),
    'california_2013'
  );
  const rasht = analyzeEpwClimate(
    generateReferenceEpw(CITY_DIRECTORY.find((c) => c.en === 'Rasht')!),
    'california_2013'
  );

  // Yazd must have much higher evaporative cooling than humid Bandar Abbas
  const yazdEvap = yazd.strategies.find((s) => s.id === 'direct_evaporative')!.percent;
  const bandarEvap = bandar.strategies.find((s) => s.id === 'direct_evaporative')!.percent;
  assert(
    yazdEvap > bandarEvap,
    `Expected Yazd evaporative cooling (${yazdEvap}%) > Bandar Abbas (${bandarEvap}%)`
  );

  // Tabriz must have much higher HDD18 than Bandar Abbas
  assert(tabriz.summary.hdd18 > bandar.summary.hdd18 * 10, 'Expected Tabriz HDD18 >> Bandar Abbas HDD18');

  // Rasht must have higher RH than Yazd
  assert(rasht.summary.annualMeanRH > yazd.summary.annualMeanRH + 35, 'Expected Rasht RH >> Yazd RH');

  console.log('\nALL CLIMATE CONSULTANT 6.0 PHYSICS & ENGINE CHECKS PASSED!');
}

runTests();
