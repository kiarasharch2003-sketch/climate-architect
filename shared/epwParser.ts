import type { EpwData, EpwHourlyRecord, EpwLocation } from './types.ts';
import { dewPointTempC, pressureFromElevation } from './psychrometrics.ts';

/**
 * Parse a standard EnergyPlus Weather (.epw) text file.
 * Handles Windows/Unix line endings, missing-value sentinels (999/9999/999999),
 * and incomplete headers gracefully.
 */
export function parseEpw(
  text: string,
  overrides?: Partial<EpwLocation>
): EpwData {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  if (lines.length < 10) {
    throw new Error('فایل EPW نامعتبر است یا تعداد خطوط آن ناکافی است.');
  }

  // Line 0: LOCATION,City,State,Country,Source,WMO,Lat,Lon,TZ,Elev
  const locLine = lines.find((l) => l.trim().toUpperCase().startsWith('LOCATION')) ?? lines[0];
  const locParts = locLine.split(',').map((s) => s.trim());

  const latitude = parseFloat(locParts[6]) || 35.69;
  const longitude = parseFloat(locParts[7]) || 51.39;
  const timezone = parseFloat(locParts[8]) || Math.round(longitude / 15);
  const elevation = parseFloat(locParts[9]) || 0;

  const location: EpwLocation = {
    city: locParts[1] || 'Unknown City',
    stateProvince: locParts[2] || '',
    country: locParts[3] || '',
    source: locParts[4] || 'EPW',
    wmo: locParts[5] || '',
    latitude,
    longitude,
    timezone,
    elevation,
    ...overrides,
  };

  const defaultPressure = pressureFromElevation(elevation);
  const records: EpwHourlyRecord[] = [];

  // Data lines normally start at index 8 (after 8 header lines)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const firstChar = line.charCodeAt(0);
    // Data lines begin with a 4-digit year (ASCII 48-57)
    if (firstChar < 48 || firstChar > 57) continue;

    const cols = line.split(',');
    if (cols.length < 22) continue;

    const year = parseInt(cols[0], 10);
    const month = parseInt(cols[1], 10);
    const day = parseInt(cols[2], 10);
    const hour = parseInt(cols[3], 10);
    if (
      Number.isNaN(month) ||
      month < 1 ||
      month > 12 ||
      Number.isNaN(day) ||
      Number.isNaN(hour)
    ) {
      continue;
    }

    const dryBulbRaw = parseFloat(cols[6]);
    const dewPointRaw = parseFloat(cols[7]);
    const rhRaw = parseFloat(cols[8]);
    const pressureRaw = parseFloat(cols[9]);
    const ghiRaw = parseFloat(cols[13]);
    const dniRaw = parseFloat(cols[14]);
    const dhiRaw = parseFloat(cols[15]);
    const windDirRaw = parseFloat(cols[20]);
    const windSpdRaw = parseFloat(cols[21]);
    const skyCoverRaw = cols.length > 22 ? parseFloat(cols[22]) : 0;
    const precipRaw = cols.length > 33 ? parseFloat(cols[33]) : 0;

    const dryBulbC =
      Number.isFinite(dryBulbRaw) && dryBulbRaw < 90 && dryBulbRaw > -80 ? dryBulbRaw : 20;
    const relHumidity =
      Number.isFinite(rhRaw) && rhRaw >= 0 && rhRaw <= 100 ? rhRaw : 45;
    const dewPointC =
      Number.isFinite(dewPointRaw) && dewPointRaw < 90 && dewPointRaw > -80
        ? dewPointRaw
        : dewPointTempC(dryBulbC, relHumidity);
    const atmPressurePa =
      Number.isFinite(pressureRaw) && pressureRaw > 50000 && pressureRaw < 120000
        ? pressureRaw
        : defaultPressure;

    const globalHorizRad =
      Number.isFinite(ghiRaw) && ghiRaw >= 0 && ghiRaw < 2000 ? ghiRaw : 0;
    const directNormalRad =
      Number.isFinite(dniRaw) && dniRaw >= 0 && dniRaw < 2000 ? dniRaw : 0;
    const diffuseHorizRad =
      Number.isFinite(dhiRaw) && dhiRaw >= 0 && dhiRaw < 2000 ? dhiRaw : 0;

    const windDirection =
      Number.isFinite(windDirRaw) && windDirRaw >= 0 && windDirRaw <= 360 ? windDirRaw % 360 : 0;
    const windSpeed =
      Number.isFinite(windSpdRaw) && windSpdRaw >= 0 && windSpdRaw < 80 ? windSpdRaw : 0;
    const totalSkyCover =
      Number.isFinite(skyCoverRaw) && skyCoverRaw >= 0 && skyCoverRaw <= 10 ? skyCoverRaw : 3;
    const precipMm =
      Number.isFinite(precipRaw) && precipRaw >= 0 && precipRaw < 500 ? precipRaw : 0;

    records.push({
      year,
      month,
      day,
      hour,
      dryBulbC,
      dewPointC,
      relHumidity,
      atmPressurePa,
      globalHorizRad,
      directNormalRad,
      diffuseHorizRad,
      windDirection,
      windSpeed,
      totalSkyCover,
      precipMm,
    });
  }

  if (records.length < 100) {
    throw new Error('رکوردهای ساعتی معتبر در فایل EPW یافت نشد.');
  }

  return { location, records };
}

/**
 * Serialize EpwData back into a standard EnergyPlus .epw text file
 * (so users can download the EPW file and even open it in Climate Consultant 6.0 directly!)
 */
export function serializeEpw(data: EpwData): string {
  const loc = data.location;
  const header = [
    `LOCATION,${loc.city},${loc.stateProvince},${loc.country},${loc.source},${loc.wmo},${loc.latitude.toFixed(3)},${loc.longitude.toFixed(3)},${loc.timezone.toFixed(1)},${loc.elevation.toFixed(1)}`,
    'DESIGN CONDITIONS,0',
    'TYPICAL/EXTREME PERIODS,0',
    'GROUND TEMPERATURES,0',
    'HOLIDAYS/DAYLIGHT SAVINGS,No,0,0,0',
    'COMMENTS 1,Generated or processed by Climate Architect (EqleemYar)',
    'COMMENTS 2,Compatible with Climate Consultant 6.0 and EnergyPlus',
    'DATA PERIODS,1,1,Data,Sunday, 1/ 1,12/31',
  ];

  const rows = data.records.map((r) => {
    return [
      r.year,
      r.month,
      r.day,
      r.hour,
      60,
      '?9?9?9?9E0?9?9?9?9?9?9?9?9?9?9?9?9?9?9?9*9*9?9?9?9',
      r.dryBulbC.toFixed(1),
      r.dewPointC.toFixed(1),
      Math.round(r.relHumidity),
      Math.round(r.atmPressurePa),
      0,
      0,
      300,
      Math.round(r.globalHorizRad),
      Math.round(r.directNormalRad),
      Math.round(r.diffuseHorizRad),
      0,
      0,
      0,
      0,
      Math.round(r.windDirection),
      r.windSpeed.toFixed(1),
      Math.round(r.totalSkyCover),
      Math.round(r.totalSkyCover),
      15.0,
      77777,
      9,
      999999999,
      0,
      0.1,
      0,
      88,
      0,
      r.precipMm.toFixed(1),
      1,
    ].join(',');
  });

  return [...header, ...rows].join('\n');
}
