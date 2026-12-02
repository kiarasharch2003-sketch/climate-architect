import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { unzipSync, strFromU8 } from 'fflate';
import type { EpwData, EpwHourlyRecord, StationSearchResult } from '../shared/types.ts';
import { parseEpw } from '../shared/epwParser.ts';
import { dewPointTempC, pressureFromElevation } from '../shared/psychrometrics.ts';
import { computeSolarPosition } from '../shared/solarGeometry.ts';
import {
  CITY_DIRECTORY,
  generateReferenceEpw,
  getOfflineReferenceStations,
} from './referenceClimates.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const CACHE_DIR = path.join(DATA_DIR, 'epw-cache');

const DOE_MASTER_GEOJSON_URL =
  'https://raw.githubusercontent.com/NREL/EnergyPlus/develop/weather/master.geojson';
const ONEBUILDING_IRAN_INDEX_URL =
  'https://climate.onebuilding.org/WMO_Region_2_Asia/IRN_Iran/index.html';

interface IndexedStation {
  id: string;
  name: string;
  country: string;
  latitude: number;
  longitude: number;
  wmo?: string;
  source: 'DOE-EnergyPlus' | 'OneBuilding';
  epwUrl: string;
}

let cachedCatalog: IndexedStation[] | null = null;
let catalogLoadingPromise: Promise<IndexedStation[]> | null = null;
let doeLoaded = false;

async function ensureDirs() {
  await fs.mkdir(CACHE_DIR, { recursive: true });
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function normalizeText(str: string): string {
  return str
    .toLowerCase()
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u200c\s_.-]+/g, ' ')
    .trim();
}

async function fetchWithTimeout(url: string, timeoutMs = 12000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'ClimateArchitect-EPW-Client/1.0',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

function hashUrl(url: string): string {
  return crypto.createHash('sha256').update(url).digest('hex').slice(0, 20);
}

function parseDoeGeoJson(json: any): IndexedStation[] {
  const features = Array.isArray(json?.features) ? json.features : [];
  const results: IndexedStation[] = [];
  for (const f of features) {
    const coords = f?.geometry?.coordinates;
    const props = f?.properties;
    if (!Array.isArray(coords) || coords.length < 2 || !props) continue;

    const htmlStr: string = String(props.epw || props.all || '');
    const hrefMatch = htmlStr.match(/href=["']([^"']+\.(?:epw|zip))["']/i);
    if (!hrefMatch) continue;

    const url = hrefMatch[1];
    const title = String(props.title || '').replace(/_/g, ' ');
    const countryMatch = title.match(/^([A-Z]{3})\b/);

    results.push({
      id: `doe:${hashUrl(url)}`,
      name: title || path.basename(url),
      country: countryMatch ? countryMatch[1] : '',
      longitude: Number(coords[0]),
      latitude: Number(coords[1]),
      source: 'DOE-EnergyPlus',
      epwUrl: url,
    });
  }
  return results;
}

/**
 * Parse OneBuilding Iran index.html (~529 TMYx zip files) and deduplicate per station,
 * keeping the newest dataset (2009-2023 > 2007-2021 > TMYx > 2004-2018)!
 */
function parseOneBuildingIranIndex(html: string): IndexedStation[] {
  const linkRegex = /href=["']([^"']*IRN_[^"']+\.zip)["']/gi;
  const bestByStation = new Map<string, { rank: number; st: IndexedStation }>();
  let match: RegExpExecArray | null;

  while ((match = linkRegex.exec(html)) !== null) {
    const relHref = match[1];
    const fullUrl = relHref.startsWith('http')
      ? relHref
      : new URL(relHref, ONEBUILDING_IRAN_INDEX_URL).toString();

    const base = path.basename(fullUrl, '.zip');
    const wmoMatch = base.match(/\.(\d{6})_/);
    const wmo = wmoMatch?.[1];
    const stationKey = wmo || base.replace(/_TMYx.*$/i, '');

    // Rank newer TMYx vintages higher
    const rank = base.includes('2009-2023')
      ? 4
      : base.includes('2007-2021')
      ? 3
      : base.endsWith('_TMYx')
      ? 2
      : 1;

    const existing = bestByStation.get(stationKey);
    if (existing && existing.rank >= rank) continue;

    const cleanName = base
      .replace(/^IRN_[A-Z]{2}_/i, '')
      .replace(/_TMYx.*$/i, '')
      .replace(/\.\d{6}$/, '')
      .replace(/[._-]+/g, ' ')
      .trim();

    const vintageTag = base.includes('2009-2023')
      ? 'TMYx 2009–2023'
      : base.includes('2007-2021')
      ? 'TMYx 2007–2021'
      : 'TMYx';

    const norm = normalizeText(cleanName);
    const known = CITY_DIRECTORY.find((c) => {
      if (c.country !== 'IRN') return false;
      const names = [c.en, ...(c.aliases ?? [])].map(normalizeText);
      return names.some((n) => norm.includes(n));
    });

    bestByStation.set(stationKey, {
      rank,
      st: {
        id: `ob:${hashUrl(fullUrl)}`,
        name: `${cleanName} (${vintageTag})`,
        country: 'IRN',
        latitude: known?.lat ?? 32.5,
        longitude: known?.lon ?? 53.0,
        wmo,
        source: 'OneBuilding',
        epwUrl: fullUrl,
      },
    });
  }

  return Array.from(bestByStation.values()).map((v) => v.st);
}

/**
 * Load OneBuilding Iran immediately (fast, ~120 KB), and lazily enrich with DOE Global GeoJSON in background
 */
export async function getStationCatalog(): Promise<IndexedStation[]> {
  if (cachedCatalog && cachedCatalog.length > 0) return cachedCatalog;
  if (catalogLoadingPromise) return catalogLoadingPromise;

  catalogLoadingPromise = (async () => {
    await ensureDirs();
    const catalogFile = path.join(DATA_DIR, 'station-catalog-v2.json');

    try {
      const stat = await fs.stat(catalogFile);
      const ageDays = (Date.now() - stat.mtimeMs) / (1000 * 60 * 60 * 24);
      if (ageDays < 7) {
        const raw = await fs.readFile(catalogFile, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          cachedCatalog = parsed;
          doeLoaded = parsed.some((s: IndexedStation) => s.source === 'DOE-EnergyPlus');
          return parsed;
        }
      }
    } catch {
      // Cache miss
    }

    const combined: IndexedStation[] = [];

    // 1. Fetch OneBuilding Iran fast (~1-2s)
    try {
      const obRes = await fetchWithTimeout(ONEBUILDING_IRAN_INDEX_URL, 10000);
      if (obRes.ok) {
        const html = await obRes.text();
        combined.push(...parseOneBuildingIranIndex(html));
      }
    } catch {
      // Offline or OneBuilding temporarily unreachable
    }

    // 2. Kick off DOE global catalog load without blocking Iran responses for too long
    const doePromise = fetchWithTimeout(DOE_MASTER_GEOJSON_URL, 22000)
      .then(async (r) => {
        if (!r.ok) return [];
        const json = await r.json();
        return parseDoeGeoJson(json);
      })
      .catch(() => [] as IndexedStation[]);

    // Wait up to 4 seconds for DOE; if slower, finish merging in background
    const fastDoe = await Promise.race([
      doePromise,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);

    if (fastDoe && fastDoe.length > 0) {
      combined.push(...fastDoe);
      doeLoaded = true;
    } else if (!doeLoaded) {
      void doePromise.then(async (lateDoe) => {
        if (lateDoe.length > 0) {
          const base = cachedCatalog ?? [];
          const merged = [...base.filter((s) => s.source !== 'DOE-EnergyPlus'), ...lateDoe];
          cachedCatalog = merged;
          doeLoaded = true;
          await fs.writeFile(catalogFile, JSON.stringify(merged), 'utf-8').catch(() => {});
        }
      });
    }

    if (combined.length > 0) {
      await fs.writeFile(catalogFile, JSON.stringify(combined), 'utf-8').catch(() => {});
    }

    cachedCatalog = combined;
    return combined;
  })();

  try {
    return await catalogLoadingPromise;
  } finally {
    catalogLoadingPromise = null;
  }
}

async function geocodeCity(
  query: string
): Promise<{ name: string; country: string; lat: number; lon: number; elev: number } | null> {
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      query
    )}&count=3&language=en&format=json`;
    const res = await fetchWithTimeout(url, 6000);
    if (!res.ok) return null;
    const data: any = await res.json();
    const first = data?.results?.[0];
    if (!first) return null;
    return {
      name: first.name,
      country: first.country_code || first.country || '',
      lat: Number(first.latitude),
      lon: Number(first.longitude),
      elev: Number(first.elevation || 0),
    };
  } catch {
    return null;
  }
}

export async function searchStations(rawQuery: string): Promise<{
  results: StationSearchResult[];
  onlineCatalogSize: number;
  geocodedMatch?: { name: string; lat: number; lon: number; country: string };
}> {
  const query = normalizeText(rawQuery);
  const catalog = await getStationCatalog().catch(() => [] as IndexedStation[]);

  if (!query) {
    const featured: StationSearchResult[] = [];
    for (const city of CITY_DIRECTORY.slice(0, 12)) {
      const terms = [city.en, ...(city.aliases ?? [])].map(normalizeText);
      const liveMatch = catalog.find(
        (s) =>
          terms.some((t) => normalizeText(s.name).includes(t)) &&
          (!s.country || s.country === city.country)
      );
      if (liveMatch) {
        featured.push({
          ...liveMatch,
          nameFa: `${city.fa} — ${liveMatch.name}`,
          countryFa: city.countryFa,
          elevation: city.elev,
        });
      } else if (city.climateProfile) {
        featured.push({
          id: `offline:${city.en.toLowerCase().replace(/\s+/g, '_')}`,
          name: city.en,
          nameFa: `${city.fa} (داده مرجع آفلاین)`,
          country: city.country,
          countryFa: city.countryFa,
          latitude: city.lat,
          longitude: city.lon,
          elevation: city.elev,
          source: 'Offline-Reference',
        });
      }
    }
    return { results: featured, onlineCatalogSize: catalog.length };
  }

  // 1. Match against Persian/English + alias dictionary
  const aliasMatches = CITY_DIRECTORY.filter((c) => {
    const allNames = [c.fa, c.en, ...(c.aliases ?? [])].map(normalizeText);
    return allNames.some((n) => n.includes(query) || query.includes(n));
  });

  const searchTerms = new Set<string>([query]);
  for (const a of aliasMatches) {
    searchTerms.add(normalizeText(a.en));
    for (const al of a.aliases ?? []) searchTerms.add(normalizeText(al));
  }

  const matched: StationSearchResult[] = [];
  const seenIds = new Set<string>();

  // 2. Direct name match in live catalog (OneBuilding Iran + DOE Global)
  for (const st of catalog) {
    const normName = normalizeText(st.name);
    let hit = false;
    for (const term of searchTerms) {
      if (term.length >= 2 && normName.includes(term)) {
        hit = true;
        break;
      }
    }
    if (hit && !seenIds.has(st.id)) {
      seenIds.add(st.id);
      const alias = aliasMatches.find((a) =>
        [a.en, ...(a.aliases ?? [])].some((n) => normName.includes(normalizeText(n)))
      );
      matched.push({
        ...st,
        nameFa: alias ? `${alias.fa} — ${st.name}` : undefined,
        countryFa: alias?.countryFa,
      });
    }
  }

  // 3. Nearest station lookup via known coordinates OR Open-Meteo Geocoding
  let geoPoint: { name: string; lat: number; lon: number; country: string; elev?: number } | null =
    aliasMatches[0]
      ? {
          name: aliasMatches[0].en,
          lat: aliasMatches[0].lat,
          lon: aliasMatches[0].lon,
          country: aliasMatches[0].country,
          elev: aliasMatches[0].elev,
        }
      : null;

  if (!geoPoint) {
    geoPoint = await geocodeCity(rawQuery);
  }

  if (geoPoint && catalog.length > 0) {
    const nearest = catalog
      .map((st) => ({
        st,
        dist: haversineKm(geoPoint!.lat, geoPoint!.lon, st.latitude, st.longitude),
      }))
      .filter((x) => x.dist <= 220)
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 6);

    for (const { st, dist } of nearest) {
      if (!seenIds.has(st.id)) {
        seenIds.add(st.id);
        matched.push({
          ...st,
          distanceKm: Math.round(dist),
          nameFa: aliasMatches[0]
            ? `${aliasMatches[0].fa} (ایستگاه نزدیک: ${st.name})`
            : undefined,
        });
      }
    }
  }

  // 4. Open-Meteo ERA5 Live Hourly EPW option (works for ANY city worldwide!)
  if (geoPoint) {
    const eraId = `era5:${geoPoint.lat.toFixed(3)},${geoPoint.lon.toFixed(3)},${encodeURIComponent(
      aliasMatches[0]?.fa || rawQuery.trim()
    )},${encodeURIComponent(geoPoint.name)},${encodeURIComponent(geoPoint.country)},${Math.round(
      geoPoint.elev || 0
    )}`;
    matched.push({
      id: eraId,
      name: `${geoPoint.name} — Open-Meteo ERA5 Real Hourly EPW (2023)`,
      nameFa: `${aliasMatches[0]?.fa || rawQuery.trim()} (فایل EPW واقعی از داده‌های ساعتی ERA5)`,
      country: geoPoint.country,
      countryFa: aliasMatches[0]?.countryFa,
      latitude: geoPoint.lat,
      longitude: geoPoint.lon,
      elevation: geoPoint.elev,
      source: 'OpenMeteo-ERA5',
    });
  }

  // 5. Offline reference fallback (always clearly ranked last)
  for (const a of aliasMatches) {
    if (a.climateProfile) {
      const offId = `offline:${a.en.toLowerCase().replace(/\s+/g, '_')}`;
      if (!seenIds.has(offId)) {
        seenIds.add(offId);
        matched.push({
          id: offId,
          name: `${a.en} (Offline WMO Reference)`,
          nameFa: `${a.fa} (داده مرجع آفلاین — فقط برای تست بدون اینترنت)`,
          country: a.country,
          countryFa: a.countryFa,
          latitude: a.lat,
          longitude: a.lon,
          elevation: a.elev,
          source: 'Offline-Reference',
        });
      }
    }
  }

  if (matched.length === 0 && catalog.length === 0) {
    return {
      results: getOfflineReferenceStations(),
      onlineCatalogSize: 0,
    };
  }

  matched.sort((a, b) => {
    const rank = (s: StationSearchResult) => {
      if (s.source === 'OneBuilding' && s.name.includes('2009–2023')) return 0;
      if (s.source === 'OneBuilding') return 1;
      if (s.source === 'DOE-EnergyPlus') return 2;
      if (s.source === 'OpenMeteo-ERA5') return 3;
      return 4;
    };
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff;
    return (a.distanceKm ?? 0) - (b.distanceKm ?? 0);
  });

  return {
    results: matched.slice(0, 18),
    onlineCatalogSize: catalog.length,
    geocodedMatch: geoPoint ?? undefined,
  };
}

async function fetchEra5AsEpw(
  lat: number,
  lon: number,
  cityFa: string,
  cityEn: string,
  country: string,
  elev: number
): Promise<EpwData> {
  await ensureDirs();
  const cacheKey = `era5_${lat.toFixed(2)}_${lon.toFixed(2)}`;
  const cachePath = path.join(CACHE_DIR, `${cacheKey}.json`);

  let json: any = null;
  try {
    const raw = await fs.readFile(cachePath, 'utf-8');
    json = JSON.parse(raw);
  } catch {
    // not cached yet
  }

  if (!json) {
    const url =
      `https://archive-api.open-meteo.com/v1/archive?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
      `&start_date=2023-01-01&end_date=2023-12-31` +
      `&hourly=temperature_2m,relative_humidity_2m,dew_point_2m,surface_pressure,shortwave_radiation,direct_normal_irradiance,diffuse_radiation,wind_speed_10m,wind_direction_10m,cloud_cover,precipitation` +
      `&wind_speed_unit=ms&timezone=auto`;

    const res = await fetchWithTimeout(url, 22000);
    if (!res.ok) {
      throw new Error(`خطا در دریافت داده‌های ساعتی ERA5 (کد ${res.status})`);
    }
    json = await res.json();
    await fs.writeFile(cachePath, JSON.stringify(json), 'utf-8').catch(() => {});
  }

  const h = json?.hourly;
  if (!h?.time || h.time.length < 8000) {
    throw new Error('پاسخ ناقص از سرویس Open-Meteo ERA5');
  }

  const tzOffset = Math.round((lon / 15) * 2) / 2;
  const elevation = Number.isFinite(json.elevation) ? Number(json.elevation) : elev;
  const tzHours = Number.isFinite(json.utc_offset_seconds)
    ? Number(json.utc_offset_seconds) / 3600
    : tzOffset;
  const defaultP = pressureFromElevation(elevation);

  const records: EpwHourlyRecord[] = [];
  for (let i = 0; i < h.time.length; i++) {
    const iso: string = h.time[i];
    const year = parseInt(iso.slice(0, 4), 10);
    const month = parseInt(iso.slice(5, 7), 10);
    const day = parseInt(iso.slice(8, 10), 10);
    const hour = parseInt(iso.slice(11, 13), 10) + 1;

    const t = Number(h.temperature_2m[i] ?? 20);
    const rh = Math.max(1, Math.min(100, Number(h.relative_humidity_2m[i] ?? 45)));
    const dp = Number.isFinite(h.dew_point_2m?.[i]) ? Number(h.dew_point_2m[i]) : dewPointTempC(t, rh);
    const pPa = Number.isFinite(h.surface_pressure?.[i]) ? Number(h.surface_pressure[i]) * 100 : defaultP;
    const ghi = Math.max(0, Number(h.shortwave_radiation?.[i] ?? 0));
    let dni = Math.max(0, Number(h.direct_normal_irradiance?.[i] ?? 0));
    let dhi = Math.max(0, Number(h.diffuse_radiation?.[i] ?? 0));

    if (ghi > 5 && dni === 0 && dhi === 0) {
      const sp = computeSolarPosition(month, day, hour, lat, lon, tzHours);
      dhi = ghi * 0.3;
      dni = sp.altitudeDeg > 5 ? (ghi - dhi) / Math.sin((sp.altitudeDeg * Math.PI) / 180) : 0;
    }

    records.push({
      year,
      month,
      day,
      hour,
      dryBulbC: Number(t.toFixed(1)),
      dewPointC: Number(dp.toFixed(1)),
      relHumidity: Math.round(rh),
      atmPressurePa: Math.round(pPa),
      globalHorizRad: Math.round(ghi),
      directNormalRad: Math.round(Math.min(1200, dni)),
      diffuseHorizRad: Math.round(dhi),
      windDirection: Math.round(Number(h.wind_direction_10m?.[i] ?? 0) % 360),
      windSpeed: Number(Math.max(0, Number(h.wind_speed_10m?.[i] ?? 0)).toFixed(1)),
      totalSkyCover: Math.round(Math.min(10, Math.max(0, Number(h.cloud_cover?.[i] ?? 0) / 10))),
      precipMm: Number(Math.max(0, Number(h.precipitation?.[i] ?? 0)).toFixed(1)),
    });
  }

  return {
    location: {
      city: cityEn,
      cityFa,
      stateProvince: '',
      country,
      source: 'Open-Meteo-ERA5-2023',
      wmo: 'ERA5',
      latitude: lat,
      longitude: lon,
      timezone: tzHours,
      elevation,
      dataOrigin: 'live-epw',
    },
    records,
  };
}

async function downloadAndParseEpwUrl(epwUrl: string, cityFa?: string): Promise<EpwData> {
  await ensureDirs();
  const cacheKey = hashUrl(epwUrl);
  const cachePath = path.join(CACHE_DIR, `${cacheKey}.epw`);

  let epwText: string | null = null;
  try {
    epwText = await fs.readFile(cachePath, 'utf-8');
  } catch {
    // Not cached yet
  }

  if (!epwText) {
    const res = await fetchWithTimeout(epwUrl, 25000);
    if (!res.ok) {
      throw new Error(`خطا در دانلود فایل EPW از سرور مرجع (HTTP ${res.status})`);
    }
    const buf = new Uint8Array(await res.arrayBuffer());

    if (epwUrl.toLowerCase().endsWith('.zip') || (buf[0] === 0x50 && buf[1] === 0x4b)) {
      const files = unzipSync(buf);
      const epwEntryName = Object.keys(files).find((k) => k.toLowerCase().endsWith('.epw'));
      if (!epwEntryName) {
        throw new Error('فایل فشرده دانلودشده شامل فایل .epw معتبر نبود.');
      }
      epwText = strFromU8(files[epwEntryName]);
    } else {
      epwText = new TextDecoder('utf-8').decode(buf);
    }

    await fs.writeFile(cachePath, epwText, 'utf-8').catch(() => {});
  }

  return parseEpw(epwText, {
    cityFa,
    dataOrigin: 'live-epw',
    epwUrl,
  });
}

export async function loadStationEpw(
  stationId: string,
  epwUrl?: string,
  cityFa?: string
): Promise<EpwData> {
  if (stationId.startsWith('offline:')) {
    const slug = stationId.slice('offline:'.length);
    const entry =
      CITY_DIRECTORY.find((c) => c.en.toLowerCase().replace(/\s+/g, '_') === slug) ??
      CITY_DIRECTORY[0];
    return generateReferenceEpw(entry);
  }

  if (stationId.startsWith('era5:')) {
    const parts = stationId.slice('era5:'.length).split(',');
    const lat = parseFloat(parts[0]);
    const lon = parseFloat(parts[1]);
    const fa = decodeURIComponent(parts[2] || '');
    const en = decodeURIComponent(parts[3] || 'Custom Location');
    const country = decodeURIComponent(parts[4] || '');
    const elev = parseFloat(parts[5] || '0');
    return await fetchEra5AsEpw(lat, lon, fa || en, en, country, elev);
  }

  let targetUrl = epwUrl;
  if (!targetUrl) {
    const catalog = await getStationCatalog();
    const st = catalog.find((s) => s.id === stationId);
    if (st) targetUrl = st.epwUrl;
  }

  if (!targetUrl) {
    throw new Error('آدرس دانلود فایل EPW برای این ایستگاه یافت نشد.');
  }

  return await downloadAndParseEpwUrl(targetUrl, cityFa);
}

export function parseUploadedEpwFile(filename: string, contentBase64: string): EpwData {
  const buf = Buffer.from(contentBase64, 'base64');
  let epwText: string;

  if (filename.toLowerCase().endsWith('.zip') || (buf[0] === 0x50 && buf[1] === 0x4b)) {
    const files = unzipSync(new Uint8Array(buf));
    const epwEntry = Object.keys(files).find((k) => k.toLowerCase().endsWith('.epw'));
    if (!epwEntry) {
      throw new Error('در فایل ZIP آپلودشده هیچ فایل .epw یافت نشد.');
    }
    epwText = strFromU8(files[epwEntry]);
  } else {
    epwText = buf.toString('utf-8');
  }

  return parseEpw(epwText, { dataOrigin: 'uploaded-epw' });
}
