/**
 * ASHRAE Fundamentals Psychrometric Equations
 * Matches Climate Consultant 6.0 psychrometric chart calculations.
 */

const STANDARD_PRESSURE_PA = 101325;

/**
 * Compute atmospheric pressure (Pa) from elevation (m) if pressure is missing.
 */
export function pressureFromElevation(elevationM: number): number {
  return STANDARD_PRESSURE_PA * Math.pow(1 - 2.25577e-5 * elevationM, 5.25588);
}

/**
 * Saturation vapor pressure over liquid water / ice (Pa)
 * ASHRAE Fundamentals 2017 (Hyland-Wexler)
 */
export function saturationVaporPressurePa(tempC: number): number {
  const T = tempC + 273.15;
  if (tempC < 0) {
    // Over ice
    const C1 = -5.6745359e3;
    const C2 = 6.3925247;
    const C3 = -9.677843e-3;
    const C4 = 6.2215701e-7;
    const C5 = 2.0747825e-9;
    const C6 = -9.484024e-13;
    const C7 = 4.1635019;
    return Math.exp(
      C1 / T + C2 + C3 * T + C4 * T * T + C5 * T * T * T + C6 * Math.pow(T, 4) + C7 * Math.log(T)
    );
  }
  const C8 = -5.8002206e3;
  const C9 = 1.3914993;
  const C10 = -4.8640239e-2;
  const C11 = 4.1764768e-5;
  const C12 = -1.4452093e-8;
  const C13 = 6.5459673;
  return Math.exp(
    C8 / T + C9 + C10 * T + C11 * T * T + C12 * T * T * T + C13 * Math.log(T)
  );
}

/**
 * Humidity ratio W in g_water / kg_dry_air
 */
export function humidityRatioGPerKg(
  tempC: number,
  relHumidityPct: number,
  pressurePa: number = STANDARD_PRESSURE_PA
): number {
  const rh = Math.max(0.1, Math.min(100, relHumidityPct)) / 100;
  const pws = saturationVaporPressurePa(tempC);
  const pw = rh * pws;
  const p = Math.max(pressurePa, pw + 1000);
  const wKgKg = (0.621945 * pw) / (p - pw);
  return Math.max(0, wKgKg * 1000);
}

/**
 * Relative humidity (%) from dry-bulb temperature (°C) and humidity ratio (g/kg)
 */
export function relativeHumidityFromW(
  tempC: number,
  wGPerKg: number,
  pressurePa: number = STANDARD_PRESSURE_PA
): number {
  const w = Math.max(0, wGPerKg) / 1000;
  const pw = (w * pressurePa) / (0.621945 + w);
  const pws = saturationVaporPressurePa(tempC);
  return Math.max(0, Math.min(100, (pw / pws) * 100));
}

/**
 * Specific enthalpy h (kJ/kg dry air)
 */
export function enthalpyKjPerKg(tempC: number, wGPerKg: number): number {
  const w = wGPerKg / 1000;
  return 1.006 * tempC + w * (2501 + 1.86 * tempC);
}

/**
 * Wet-bulb temperature (°C) via Stull (2011) accurate empirical formula
 * Error < 0.3°C across -20°C..50°C and 5%..99% RH.
 */
export function wetBulbTempC(tempC: number, relHumidityPct: number): number {
  const rh = Math.max(1, Math.min(100, relHumidityPct));
  return (
    tempC * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) +
    Math.atan(tempC + rh) -
    Math.atan(rh - 1.676331) +
    0.00391838 * Math.pow(rh, 1.5) * Math.atan(0.023101 * rh) -
    4.686035
  );
}

/**
 * Dew-point temperature (°C) from dry-bulb and relative humidity
 */
export function dewPointTempC(tempC: number, relHumidityPct: number): number {
  const rh = Math.max(1, Math.min(100, relHumidityPct)) / 100;
  const a = 17.625;
  const b = 243.04;
  const gamma = Math.log(rh) + (a * tempC) / (b + tempC);
  return (b * gamma) / (a - gamma);
}

/**
 * Compute points along a constant Relative Humidity curve for plotting the psychrometric chart
 */
export function computeRhCurve(
  rhPct: number,
  tMin: number = -10,
  tMax: number = 50,
  step: number = 1,
  pressurePa: number = STANDARD_PRESSURE_PA,
  wMax: number = 30
): Array<{ t: number; w: number }> {
  const pts: Array<{ t: number; w: number }> = [];
  for (let t = tMin; t <= tMax + 0.001; t += step) {
    const w = humidityRatioGPerKg(t, rhPct, pressurePa);
    if (w <= wMax + 2) {
      pts.push({ t, w: Math.min(w, wMax) });
    }
  }
  return pts;
}
