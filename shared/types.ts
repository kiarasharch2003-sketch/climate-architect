export type ComfortModelId = 'california_2013' | 'ashrae55_2004' | 'adaptive_55_2010';

export interface EpwLocation {
  city: string;
  cityFa?: string;
  stateProvince: string;
  country: string;
  source: string;
  wmo: string;
  latitude: number;
  longitude: number;
  timezone: number;
  elevation: number;
  dataOrigin?: 'live-epw' | 'uploaded-epw' | 'offline-reference';
  epwUrl?: string;
}

export interface EpwHourlyRecord {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 1-24
  dryBulbC: number;
  dewPointC: number;
  relHumidity: number; // 0-100
  atmPressurePa: number;
  globalHorizRad: number; // Wh/m2
  directNormalRad: number; // Wh/m2
  diffuseHorizRad: number; // Wh/m2
  windDirection: number; // degrees (0=N, 90=E, 180=S, 270=W)
  windSpeed: number; // m/s
  totalSkyCover: number; // 0-10
  precipMm: number;
}

export interface EpwData {
  location: EpwLocation;
  records: EpwHourlyRecord[];
  rawText?: string;
}

export type StrategyId =
  | 'comfort'
  | 'sun_shading'
  | 'high_thermal_mass'
  | 'high_thermal_mass_night_flush'
  | 'direct_evaporative'
  | 'two_stage_evaporative'
  | 'natural_ventilation'
  | 'fan_forced_ventilation'
  | 'internal_heat_gain'
  | 'passive_solar_low_mass'
  | 'passive_solar_high_mass'
  | 'wind_protection'
  | 'humidification'
  | 'dehumidification'
  | 'mechanical_cooling'
  | 'mechanical_heating';

export interface PsychroPoint {
  t: number; // Dry bulb °C
  w: number; // Humidity ratio g/kg
}

export interface StrategyResult {
  id: StrategyId;
  number: number; // 1..16 (Climate Consultant numbering)
  nameFa: string;
  nameEn: string;
  category: 'comfort' | 'passive' | 'active';
  color: string;
  hours: number;
  percent: number;
  polygon: PsychroPoint[]; // Boundary polygon on psychrometric chart
  descriptionFa: string;
  designTipFa: string;
}

export interface MonthlyStats {
  month: number; // 1..12
  nameFa: string;
  shortFa: string;
  minTemp: number;
  meanMinTemp: number;
  meanTemp: number;
  meanMaxTemp: number;
  maxTemp: number;
  meanRH: number;
  meanDiurnalSwing: number;
  ghiKwhM2: number;
  dniKwhM2: number;
  dhiKwhM2: number;
  meanWindSpeed: number;
  prevailingWindDir: number;
  comfortHours: number;
  overheatedHours: number;
  underheatedHours: number;
}

export interface WindSector {
  index: number; // 0..15 (22.5 deg steps)
  labelEn: string;
  labelFa: string;
  azimuthDeg: number;
  totalHours: number;
  percent: number;
  avgSpeed: number;
  coldHours: number; // T < 18°C
  comfortHours: number; // 18 <= T <= 26°C
  hotHours: number; // T > 26°C
}

export interface FacadeShadingProfile {
  key: 'S' | 'SE' | 'SW' | 'E' | 'W' | 'NE' | 'NW' | 'N';
  azimuthDeg: number; // 0=N, 90=E, 180=S, 270=W
  labelFa: string;
  overheatedSunHours: number;
  underheatedSunHours: number;
  overheatedRadKwhM2: number;
  underheatedRadKwhM2: number;
  annualRadKwhM2: number;
  optimalVsaDeg: number; // Vertical Shadow Angle cutoff (deg from horizontal)
  summerSolsticeNoonAltDeg: number;
  winterSolsticeNoonAltDeg: number;
  recommendedOverhangDepthRatio: number; // D / H
  recommendedFinDepthRatio: number; // Fin depth / spacing or width
  recommendedDeviceFa: string;
  overheatedBlockedPct: number;
  winterAdmittedPct: number;
  recommendedWwrPct: [number, number]; // [min%, max%]
}

export interface OrientationScorePoint {
  azimuthDeg: number; // Orientation of main facade (e.g. 180 = South, 165 = 15° East of South)
  rotationFromSouthDeg: number; // -90..+90 (positive = East of South, negative = West of South)
  winterBeneficialKwhM2: number;
  summerOverheatedKwhM2: number;
  netScore: number; // 0..100 solar-only optimality score
  combinedScore: number; // 0..100 solar + prevailing wind alignment score
}

export interface OrientationAnalysis {
  aspectRatio: number; // Length / Width (e.g. 1.6)
  bestMainFacadeAzimuthDeg: number; // Solar optimal azimuth
  bestRotationFromSouthDeg: number; // + = East of South, - = West of South
  bestCombinedAzimuthDeg: number; // Solar + Wind optimal azimuth
  bestCombinedRotationFromSouthDeg: number;
  rotationSummaryFa: string;
  combinedRotationSummaryFa: string;
  bestScore: number;
  worstAzimuthDeg: number;
  solarLoadReductionPct: number;
  recommendedAspectRatioRange: [number, number];
  recommendedPlanAxisFa: string;
  windAlignmentNoteFa: string;
  scores: OrientationScorePoint[];
}

export interface ShadingCalculationInput {
  facadeAzimuthDeg: number;
  windowHeightM: number;
  windowWidthM: number;
  headGapM: number; // Distance from top of glass to overhang underside
  overhangDepthM?: number; // Optional override to test custom overhang depth
  finDepthM?: number; // Optional vertical fin depth
}

export interface ShadingCalculationOutput {
  facadeAzimuthDeg: number;
  optimalVsaDeg: number;
  recommendedOverhangDepthM: number;
  recommendedSideExtensionM: number;
  recommendedFinDepthM: number;
  recommendedLouverAngleDeg: number;
  recommendedDeviceTypeFa: string;
  actualVsaDeg: number;
  overheatedBlockedPct: number;
  winterAdmittedPct: number;
  overheatedRadSavedKwhM2: number;
  summerNoonShadowHeightM: number;
  winterNoonSunlitHeightM: number;
  /** Facade-specific representative solar angles for accurate SVG section & plan diagrams */
  criticalSummerVsaDeg: number;
  criticalWinterVsaDeg: number;
  criticalSummerHsaDeg: number;
  criticalSummerHourLabelFa: string;
  criticalWinterHourLabelFa: string;
  isEastWestDominant: boolean;
  notesFa: string[];
}

export interface HourlyChartSample {
  month: number;
  day: number;
  hour: number;
  t: number; // dryBulbC
  rh: number;
  w: number; // g/kg
  solarAlt: number;
  solarAz: number;
  ghi: number;
  zone: 'comfort' | 'hot' | 'cold';
}

export interface ArchitecturalRecommendation {
  id: string;
  category:
    | 'orientation'
    | 'shading'
    | 'massing'
    | 'envelope'
    | 'ventilation'
    | 'passive_systems'
    | 'microclimate';
  priority: 'critical' | 'high' | 'recommended';
  titleFa: string;
  metricBadge: string;
  summaryFa: string;
  bulletsFa: string[];
}

export interface ClimateSummaryKPIs {
  annualMeanTempC: number;
  annualMinTempC: number;
  annualMaxTempC: number;
  summerMeanMaxC: number; // Jun-Aug mean daily max
  winterMeanMinC: number; // Dec-Feb mean daily min
  meanDiurnalSwingC: number;
  annualMeanRH: number;
  annualGhiKwhM2: number;
  annualDniKwhM2: number;
  meanWindSpeedMs: number;
  hdd18: number; // Heating Degree Days base 18°C
  cdd18: number; // Cooling Degree Days base 18°C
  cdd24: number; // Cooling Degree Days base 24°C
  frostHours: number; // T <= 0°C
  extremeHotHours: number; // T >= 35°C
  comfortHoursCount: number;
  comfortPercent: number;
  passiveAchievablePercent: number;
  activeRequiredPercent: number;
  dominantPrevailingWindFa: string;
  summerCoolingWindFa: string;
  winterColdWindFa: string;
  koppenCode: string;
  koppenNameFa: string;
  iranClimateZoneFa: string;
  comfortRangeC: [number, number];
}

export interface ClimateAnalysisResult {
  location: EpwLocation;
  comfortModel: ComfortModelId;
  summary: ClimateSummaryKPIs;
  strategies: StrategyResult[];
  /** Bitmask per hour (bits 0..15 = strategies 1..16, bit 16 = hot, bit 17 = cold, bit 18 = humid, bit 19 = dry) */
  hourlyMasks: number[];
  /** Climate Consultant "Best Set of Design Strategies" recommended default selection */
  bestSetStrategyIds: StrategyId[];
  monthly: MonthlyStats[];
  windRose: WindSector[];
  orientation: OrientationAnalysis;
  facadeShading: FacadeShadingProfile[];
  hourlySamples: HourlyChartSample[];
  recommendations: ArchitecturalRecommendation[];
  executiveSummaryFa: string;
}

export interface StationSearchResult {
  id: string;
  name: string;
  nameFa?: string;
  country: string;
  countryFa?: string;
  latitude: number;
  longitude: number;
  elevation?: number;
  wmo?: string;
  source: 'DOE-EnergyPlus' | 'OneBuilding' | 'OpenMeteo-ERA5' | 'Offline-Reference';
  epwUrl?: string;
  distanceKm?: number;
}
