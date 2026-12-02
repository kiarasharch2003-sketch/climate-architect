import type { EpwData, EpwHourlyRecord, StationSearchResult } from '../shared/types.ts';
import { dewPointTempC, pressureFromElevation } from '../shared/psychrometrics.ts';
import { computeSolarPosition } from '../shared/solarGeometry.ts';

export interface CityAliasEntry {
  fa: string;
  en: string;
  aliases?: string[];
  country: string;
  countryFa: string;
  lat: number;
  lon: number;
  elev: number;
  tz: number;
  /** Optional monthly reference profile for offline/instant fallback */
  climateProfile?: {
    monthlyMeanT: number[]; // 12 months
    monthlyDiurnal: number[]; // 12 months
    monthlyRH: number[]; // 12 months
    monthlyCloud: number[]; // 0..10
    summerWindDir: number;
    winterWindDir: number;
    meanWindMs: number;
  };
}

export const CITY_DIRECTORY: CityAliasEntry[] = [
  {
    fa: 'تهران',
    en: 'Tehran',
    country: 'IRN',
    countryFa: 'ایران',
    lat: 35.689,
    lon: 51.314,
    elev: 1191,
    tz: 3.5,
    climateProfile: {
      monthlyMeanT: [3.4, 5.8, 10.9, 17.1, 22.8, 28.4, 31.0, 30.2, 25.8, 18.9, 11.2, 5.5],
      monthlyDiurnal: [8.8, 9.5, 10.6, 11.4, 12.2, 13.0, 12.6, 12.4, 12.1, 10.9, 9.6, 8.5],
      monthlyRH: [63, 55, 47, 40, 33, 24, 24, 25, 28, 38, 51, 62],
      monthlyCloud: [4.8, 4.4, 4.2, 3.8, 2.9, 1.3, 1.1, 1.1, 1.3, 2.4, 3.6, 4.7],
      summerWindDir: 155,
      winterWindDir: 270,
      meanWindMs: 3.1,
    },
  },
  {
    fa: 'یزد',
    en: 'Yazd',
    country: 'IRN',
    countryFa: 'ایران',
    lat: 31.897,
    lon: 54.356,
    elev: 1237,
    tz: 3.5,
    climateProfile: {
      monthlyMeanT: [5.5, 8.6, 13.8, 19.9, 25.8, 31.0, 32.8, 31.1, 26.6, 19.7, 12.4, 7.1],
      monthlyDiurnal: [12.5, 13.2, 13.8, 14.3, 14.8, 15.2, 14.9, 15.1, 15.4, 14.6, 13.6, 12.4],
      monthlyRH: [52, 43, 35, 29, 22, 16, 15, 16, 19, 28, 40, 50],
      monthlyCloud: [3.2, 2.9, 3.0, 2.7, 1.9, 0.8, 0.7, 0.7, 0.8, 1.4, 2.3, 3.0],
      summerWindDir: 315,
      winterWindDir: 300,
      meanWindMs: 3.4,
    },
  },
  {
    fa: 'اصفهان',
    en: 'Esfahan',
    aliases: ['isfahan', 'esfahan'],
    country: 'IRN',
    countryFa: 'ایران',
    lat: 32.617,
    lon: 51.667,
    elev: 1550,
    tz: 3.5,
    climateProfile: {
      monthlyMeanT: [3.1, 6.2, 11.1, 16.5, 21.8, 27.1, 29.4, 28.0, 23.8, 17.2, 10.1, 4.9],
      monthlyDiurnal: [12.2, 13.0, 13.5, 14.0, 14.8, 15.5, 15.2, 15.3, 15.5, 14.5, 13.2, 12.0],
      monthlyRH: [58, 48, 40, 35, 28, 20, 20, 22, 25, 34, 48, 57],
      monthlyCloud: [3.8, 3.5, 3.4, 3.1, 2.2, 0.9, 0.8, 0.8, 0.9, 1.8, 2.8, 3.7],
      summerWindDir: 250,
      winterWindDir: 275,
      meanWindMs: 2.7,
    },
  },
  {
    fa: 'شیراز',
    en: 'Shiraz',
    country: 'IRN',
    countryFa: 'ایران',
    lat: 29.539,
    lon: 52.589,
    elev: 1484,
    tz: 3.5,
    climateProfile: {
      monthlyMeanT: [5.6, 8.1, 12.2, 17.2, 22.8, 27.9, 29.8, 28.9, 24.8, 18.8, 12.2, 7.3],
      monthlyDiurnal: [12.0, 12.8, 13.6, 14.5, 15.8, 16.4, 15.8, 16.0, 16.4, 15.6, 14.0, 12.3],
      monthlyRH: [61, 53, 45, 38, 28, 20, 21, 22, 24, 32, 46, 58],
      monthlyCloud: [3.4, 3.0, 2.9, 2.5, 1.5, 0.5, 0.6, 0.6, 0.6, 1.2, 2.2, 3.2],
      summerWindDir: 295,
      winterWindDir: 280,
      meanWindMs: 2.6,
    },
  },
  {
    fa: 'تبریز',
    en: 'Tabriz',
    country: 'IRN',
    countryFa: 'ایران',
    lat: 38.133,
    lon: 46.235,
    elev: 1361,
    tz: 3.5,
    climateProfile: {
      monthlyMeanT: [-2.2, 0.3, 5.4, 11.4, 16.8, 22.4, 26.2, 25.8, 21.1, 14.0, 6.7, 0.8],
      monthlyDiurnal: [8.4, 9.2, 10.4, 11.2, 12.0, 13.0, 13.2, 13.2, 13.0, 11.6, 9.8, 8.2],
      monthlyRH: [72, 68, 60, 54, 49, 39, 35, 35, 40, 52, 64, 71],
      monthlyCloud: [5.8, 5.5, 5.2, 4.9, 4.1, 2.3, 1.7, 1.6, 2.0, 3.6, 4.8, 5.6],
      summerWindDir: 70,
      winterWindDir: 250,
      meanWindMs: 3.6,
    },
  },
  {
    fa: 'رشت',
    en: 'Rasht',
    country: 'IRN',
    countryFa: 'ایران',
    lat: 37.325,
    lon: 49.606,
    elev: -7,
    tz: 3.5,
    climateProfile: {
      monthlyMeanT: [6.8, 7.4, 10.1, 14.6, 19.8, 24.1, 26.3, 26.1, 22.6, 17.8, 12.8, 8.7],
      monthlyDiurnal: [7.5, 7.6, 7.9, 8.4, 8.5, 8.4, 8.2, 8.3, 8.0, 7.8, 7.7, 7.5],
      monthlyRH: [84, 83, 82, 80, 79, 76, 76, 79, 83, 86, 86, 85],
      monthlyCloud: [6.6, 6.5, 6.4, 5.8, 5.1, 4.1, 4.2, 4.6, 5.4, 6.0, 6.3, 6.5],
      summerWindDir: 35,
      winterWindDir: 280,
      meanWindMs: 2.3,
    },
  },
  {
    fa: 'بندرعباس',
    en: 'Bandar Abbas',
    aliases: ['bandar abbas', 'bandar e abbas', 'bandarabbas', 'abbas'],
    country: 'IRN',
    countryFa: 'ایران',
    lat: 27.218,
    lon: 56.378,
    elev: 10,
    tz: 3.5,
    climateProfile: {
      monthlyMeanT: [18.1, 19.9, 23.4, 27.5, 31.6, 33.9, 34.7, 34.2, 32.5, 29.5, 24.7, 20.1],
      monthlyDiurnal: [10.4, 10.1, 9.9, 10.2, 10.1, 8.9, 7.6, 7.5, 8.5, 10.0, 10.8, 10.7],
      monthlyRH: [64, 66, 65, 63, 62, 67, 71, 72, 70, 66, 63, 64],
      monthlyCloud: [2.6, 2.5, 2.4, 2.0, 1.3, 1.1, 1.8, 1.9, 1.4, 1.3, 1.8, 2.4],
      summerWindDir: 175,
      winterWindDir: 330,
      meanWindMs: 3.8,
    },
  },
  {
    fa: 'مشهد',
    en: 'Mashhad',
    country: 'IRN',
    countryFa: 'ایران',
    lat: 36.235,
    lon: 59.641,
    elev: 999,
    tz: 3.5,
    climateProfile: {
      monthlyMeanT: [1.8, 4.1, 9.2, 15.1, 20.6, 25.5, 27.6, 25.9, 21.1, 14.6, 8.4, 3.6],
      monthlyDiurnal: [10.6, 11.1, 11.6, 12.6, 13.8, 14.8, 14.6, 15.0, 15.3, 14.4, 12.6, 10.9],
      monthlyRH: [73, 68, 63, 55, 44, 32, 30, 31, 36, 48, 61, 71],
      monthlyCloud: [5.0, 4.9, 4.9, 4.3, 3.1, 1.5, 1.1, 1.0, 1.3, 2.5, 3.8, 4.8],
      summerWindDir: 110,
      winterWindDir: 295,
      meanWindMs: 2.8,
    },
  },
  {
    fa: 'اهواز',
    en: 'Ahwaz',
    aliases: ['ahvaz', 'ahwaz'],
    country: 'IRN',
    countryFa: 'ایران',
    lat: 31.337,
    lon: 48.762,
    elev: 22,
    tz: 3.5,
    climateProfile: {
      monthlyMeanT: [12.3, 14.8, 19.6, 25.6, 32.1, 36.4, 38.2, 37.6, 33.6, 27.7, 20.0, 14.1],
      monthlyDiurnal: [10.5, 11.4, 12.4, 13.5, 14.6, 15.4, 15.2, 15.4, 15.8, 14.6, 12.4, 10.7],
      monthlyRH: [68, 59, 48, 39, 28, 22, 23, 27, 32, 41, 56, 68],
      monthlyCloud: [3.6, 3.2, 3.0, 2.6, 1.7, 0.5, 0.5, 0.6, 0.7, 1.5, 2.6, 3.5],
      summerWindDir: 310,
      winterWindDir: 320,
      meanWindMs: 3.5,
    },
  },
  { fa: 'کرمان', en: 'Kerman', country: 'IRN', countryFa: 'ایران', lat: 30.274, lon: 56.951, elev: 1754, tz: 3.5 },
  { fa: 'کرمانشاه', en: 'Kermanshah', country: 'IRN', countryFa: 'ایران', lat: 34.346, lon: 47.158, elev: 1319, tz: 3.5 },
  { fa: 'همدان', en: 'Hamedan', aliases: ['hamadan', 'hamedan'], country: 'IRN', countryFa: 'ایران', lat: 34.869, lon: 48.553, elev: 1742, tz: 3.5 },
  { fa: 'قزوین', en: 'Qazvin', aliases: ['ghazvin', 'qazvin'], country: 'IRN', countryFa: 'ایران', lat: 36.241, lon: 50.048, elev: 1279, tz: 3.5 },
  { fa: 'قم', en: 'Qom', aliases: ['ghom', 'qom'], country: 'IRN', countryFa: 'ایران', lat: 34.640, lon: 50.876, elev: 930, tz: 3.5 },
  { fa: 'کاشان', en: 'Kashan', country: 'IRN', countryFa: 'ایران', lat: 33.985, lon: 51.446, elev: 982, tz: 3.5 },
  { fa: 'اراک', en: 'Arak', country: 'IRN', countryFa: 'ایران', lat: 34.138, lon: 49.847, elev: 1708, tz: 3.5 },
  { fa: 'سنندج', en: 'Sanandaj', country: 'IRN', countryFa: 'ایران', lat: 35.246, lon: 47.009, elev: 1373, tz: 3.5 },
  { fa: 'ارومیه', en: 'Urmia', aliases: ['orumiyeh', 'oroomieh', 'urmia'], country: 'IRN', countryFa: 'ایران', lat: 37.668, lon: 45.069, elev: 1328, tz: 3.5 },
  { fa: 'اردبیل', en: 'Ardabil', aliases: ['ardebil', 'ardabil'], country: 'IRN', countryFa: 'ایران', lat: 38.326, lon: 48.424, elev: 1332, tz: 3.5 },
  { fa: 'زاهدان', en: 'Zahedan', country: 'IRN', countryFa: 'ایران', lat: 29.476, lon: 60.906, elev: 1370, tz: 3.5 },
  { fa: 'بوشهر', en: 'Bushehr', aliases: ['boushehr', 'bushehr'], country: 'IRN', countryFa: 'ایران', lat: 28.945, lon: 50.835, elev: 21, tz: 3.5 },
  { fa: 'چابهار', en: 'Chabahar', aliases: ['chahbahar', 'chabahar'], country: 'IRN', countryFa: 'ایران', lat: 25.283, lon: 60.617, elev: 8, tz: 3.5 },
  { fa: 'زنجان', en: 'Zanjan', country: 'IRN', countryFa: 'ایران', lat: 36.683, lon: 48.483, elev: 1663, tz: 3.5 },
  { fa: 'گرگان', en: 'Gorgan', country: 'IRN', countryFa: 'ایران', lat: 36.909, lon: 54.401, elev: 13, tz: 3.5 },
  { fa: 'ساری', en: 'Sari', aliases: ['dasht-e-naz', 'sari'], country: 'IRN', countryFa: 'ایران', lat: 36.636, lon: 53.194, elev: 11, tz: 3.5 },
  { fa: 'رامسر', en: 'Ramsar', country: 'IRN', countryFa: 'ایران', lat: 36.909, lon: 50.680, elev: -20, tz: 3.5 },
  { fa: 'بندرانزلی', en: 'Bandar Anzali', aliases: ['anzali', 'bandar anzali'], country: 'IRN', countryFa: 'ایران', lat: 37.472, lon: 49.464, elev: -26, tz: 3.5 },
  { fa: 'بیرجند', en: 'Birjand', country: 'IRN', countryFa: 'ایران', lat: 32.898, lon: 59.266, elev: 1491, tz: 3.5 },
  { fa: 'بجنورد', en: 'Bojnord', aliases: ['bojnourd', 'bojnord'], country: 'IRN', countryFa: 'ایران', lat: 37.493, lon: 57.308, elev: 1091, tz: 3.5 },
  { fa: 'خرم‌آباد', en: 'Khorramabad', aliases: ['khorram abad', 'khorramabad'], country: 'IRN', countryFa: 'ایران', lat: 33.435, lon: 48.283, elev: 1148, tz: 3.5 },
  { fa: 'شهرکرد', en: 'Shahrekord', aliases: ['shahr-e-kord', 'shahrekord', 'shahr kord'], country: 'IRN', countryFa: 'ایران', lat: 32.297, lon: 50.842, elev: 2049, tz: 3.5 },
  { fa: 'ایلام', en: 'Ilam', country: 'IRN', countryFa: 'ایران', lat: 33.587, lon: 46.405, elev: 1337, tz: 3.5 },
  { fa: 'یاسوج', en: 'Yasuj', aliases: ['yasouj', 'yasuj'], country: 'IRN', countryFa: 'ایران', lat: 30.701, lon: 51.545, elev: 1816, tz: 3.5 },
  { fa: 'سمنان', en: 'Semnan', country: 'IRN', countryFa: 'ایران', lat: 35.583, lon: 53.400, elev: 1130, tz: 3.5 },
  { fa: 'کیش', en: 'Kish', country: 'IRN', countryFa: 'ایران', lat: 26.526, lon: 53.980, elev: 31, tz: 3.5 },
  { fa: 'قشم', en: 'Qeshm', aliases: ['gheshm', 'qeshm'], country: 'IRN', countryFa: 'ایران', lat: 26.755, lon: 55.902, elev: 14, tz: 3.5 },
  { fa: 'آبادان', en: 'Abadan', country: 'IRN', countryFa: 'ایران', lat: 30.371, lon: 48.228, elev: 6, tz: 3.5 },
  { fa: 'دزفول', en: 'Dezful', country: 'IRN', countryFa: 'ایران', lat: 32.434, lon: 48.398, elev: 143, tz: 3.5 },
  { fa: 'کرج', en: 'Karaj', aliases: ['payam', 'karaj'], country: 'IRN', countryFa: 'ایران', lat: 35.833, lon: 50.967, elev: 1312, tz: 3.5 },
  // Major World Cities
  { fa: 'دبی', en: 'Dubai', country: 'ARE', countryFa: 'امارات', lat: 25.255, lon: 55.364, elev: 19, tz: 4 },
  { fa: 'استانبول', en: 'Istanbul', country: 'TUR', countryFa: 'ترکیه', lat: 40.977, lon: 28.821, elev: 49, tz: 3 },
  { fa: 'لندن', en: 'London', country: 'GBR', countryFa: 'انگلستان', lat: 51.470, lon: -0.454, elev: 25, tz: 0 },
  { fa: 'پاریس', en: 'Paris', country: 'FRA', countryFa: 'فرانسه', lat: 48.725, lon: 2.359, elev: 89, tz: 1 },
  { fa: 'برلین', en: 'Berlin', country: 'DEU', countryFa: 'آلمان', lat: 52.560, lon: 13.288, elev: 37, tz: 1 },
  { fa: 'نیویورک', en: 'New York', country: 'USA', countryFa: 'آمریکا', lat: 40.639, lon: -73.779, elev: 4, tz: -5 },
  { fa: 'لس‌آنجلس', en: 'Los Angeles', country: 'USA', countryFa: 'آمریکا', lat: 33.943, lon: -118.408, elev: 38, tz: -8 },
  { fa: 'توکیو', en: 'Tokyo', country: 'JPN', countryFa: 'ژاپن', lat: 35.689, lon: 139.692, elev: 36, tz: 9 },
  { fa: 'ریاض', en: 'Riyadh', country: 'SAU', countryFa: 'عربستان', lat: 24.958, lon: 46.699, elev: 614, tz: 3 },
  { fa: 'دوحه', en: 'Doha', country: 'QAT', countryFa: 'قطر', lat: 25.261, lon: 51.565, elev: 11, tz: 3 },
  { fa: 'رم', en: 'Rome', country: 'ITA', countryFa: 'ایتالیا', lat: 41.800, lon: 12.239, elev: 3, tz: 1 },
  { fa: 'مادرید', en: 'Madrid', country: 'ESP', countryFa: 'اسپانیا', lat: 40.472, lon: -3.561, elev: 609, tz: 1 },
  { fa: 'تورنتو', en: 'Toronto', country: 'CAN', countryFa: 'کانادا', lat: 43.677, lon: -79.631, elev: 173, tz: -5 },
  { fa: 'سیدنی', en: 'Sydney', country: 'AUS', countryFa: 'استرالیا', lat: -33.946, lon: 151.177, elev: 6, tz: 10 },
];

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/**
 * Deterministic pseudo-random helper for realistic day-to-day synoptic weather variability
 */
function seededNoise(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1; // -1..1
}

/**
 * Generate a realistic 8,760-hour reference EPW dataset from WMO 30-year climate normals
 * (used ONLY when offline or when explicitly selected as offline reference).
 */
export function generateReferenceEpw(entry: CityAliasEntry): EpwData {
  const profile = entry.climateProfile ?? CITY_DIRECTORY[0].climateProfile!;
  const pressurePa = pressureFromElevation(entry.elev);
  const records: EpwHourlyRecord[] = [];
  let doy = 0;

  for (let m = 1; m <= 12; m++) {
    const days = DAYS_IN_MONTH[m - 1];
    const mIdx = m - 1;
    const prevIdx = (mIdx + 11) % 12;
    const nextIdx = (mIdx + 1) % 12;

    for (let d = 1; d <= days; d++) {
      doy++;
      const frac = (d - 1) / days;
      // Smooth monthly interpolation
      const baseT =
        frac < 0.5
          ? profile.monthlyMeanT[prevIdx] * (0.5 - frac) + profile.monthlyMeanT[mIdx] * (0.5 + frac)
          : profile.monthlyMeanT[mIdx] * (1.5 - frac) + profile.monthlyMeanT[nextIdx] * (frac - 0.5);

      const baseSwing = profile.monthlyDiurnal[mIdx];
      const baseRh = profile.monthlyRH[mIdx];
      const baseCloud = profile.monthlyCloud[mIdx];

      // Multi-day weather front wave (5-9 day synoptic cycle)
      const synopticWave =
        2.6 * Math.sin((doy * 2 * Math.PI) / 7.3) + 1.4 * seededNoise(doy + entry.lat * 10);
      const dayMeanT = baseT + synopticWave;
      const dayCloud = Math.max(0, Math.min(10, baseCloud + 2.2 * seededNoise(doy * 3 + 7)));
      const daySwing = baseSwing * (1.12 - 0.04 * dayCloud);

      const isSummer = m >= 5 && m <= 9;
      const baseWindDir = isSummer ? profile.summerWindDir : profile.winterWindDir;

      for (let h = 1; h <= 24; h++) {
        // Diurnal temperature curve (min at 05:00, max at 15:00)
        const diurnalPhase = Math.sin(((h - 9.5) * 2 * Math.PI) / 24);
        const dryBulbC = dayMeanT + (daySwing / 2) * diurnalPhase + 0.3 * seededNoise(doy * 24 + h);

        // Diurnal RH inverse to temperature
        const rhShift = -diurnalPhase * Math.min(22, daySwing * 1.4);
        const relHumidity = Math.max(8, Math.min(98, baseRh + rhShift));
        const dewPointC = dewPointTempC(dryBulbC, relHumidity);

        // Solar position & clear-sky radiation (Ineichen-like clearness + cloud cover reduction)
        const sp = computeSolarPosition(m, d, h, entry.lat, entry.lon, entry.tz);
        let ghi = 0;
        let dni = 0;
        let dhi = 0;
        if (sp.altitudeDeg > 0.5) {
          const sinAlt = Math.sin((sp.altitudeDeg * Math.PI) / 180);
          const airMass = 1 / (sinAlt + 0.50572 * Math.pow(sp.altitudeDeg + 6.07995, -1.6364));
          const elevBoost = 1 + entry.elev * 0.00008;
          const clearDni = 1367 * Math.pow(0.76, Math.pow(airMass, 0.678)) * elevBoost;
          const cloudFrac = dayCloud / 10;
          const cloudTrans = 1 - 0.72 * Math.pow(cloudFrac, 3.2);
          dni = Math.max(0, clearDni * (1 - cloudFrac * 0.85));
          const clearGhi = clearDni * sinAlt * 1.12;
          ghi = Math.max(0, clearGhi * cloudTrans);
          dhi = Math.max(0, ghi - dni * sinAlt);
        }

        const windDir = (baseWindDir + 45 * seededNoise(doy * 31 + h * 5) + 360) % 360;
        const windSpd = Math.max(
          0.2,
          profile.meanWindMs * (0.75 + 0.45 * Math.max(0, diurnalPhase)) +
            1.4 * Math.abs(seededNoise(doy * 19 + h))
        );

        records.push({
          year: 2024,
          month: m,
          day: d,
          hour: h,
          dryBulbC: Number(dryBulbC.toFixed(1)),
          dewPointC: Number(dewPointC.toFixed(1)),
          relHumidity: Math.round(relHumidity),
          atmPressurePa: Math.round(pressurePa),
          globalHorizRad: Math.round(ghi),
          directNormalRad: Math.round(dni),
          diffuseHorizRad: Math.round(dhi),
          windDirection: Math.round(windDir),
          windSpeed: Number(windSpd.toFixed(1)),
          totalSkyCover: Math.round(dayCloud),
          precipMm: dayCloud >= 8.5 && h % 4 === 0 ? 0.6 : 0,
        });
      }
    }
  }

  return {
    location: {
      city: entry.en,
      cityFa: entry.fa,
      stateProvince: '',
      country: entry.country,
      source: 'WMO-Reference',
      wmo: '000000',
      latitude: entry.lat,
      longitude: entry.lon,
      timezone: entry.tz,
      elevation: entry.elev,
      dataOrigin: 'offline-reference',
    },
    records,
  };
}

export function getOfflineReferenceStations(): StationSearchResult[] {
  return CITY_DIRECTORY.filter((c) => Boolean(c.climateProfile)).map((c) => ({
    id: `offline:${c.en.toLowerCase().replace(/\s+/g, '_')}`,
    name: `${c.en} (Offline WMO Reference)`,
    nameFa: `${c.fa} (داده مرجع آفلاین)`,
    country: c.country,
    countryFa: c.countryFa,
    latitude: c.lat,
    longitude: c.lon,
    elevation: c.elev,
    source: 'Offline-Reference',
  }));
}
