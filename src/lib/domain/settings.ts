import {
  DEFAULT_STAGE_SLAS,
  DEFAULT_STAGE_SLA_L2_GRACE_MIN,
  SLA_STAGE_KEYS,
  type StageSlaConfig,
} from "./sla";

export interface CompanySettings {
  shelfLifeMin: number;
  amberThresholdMin: number;
  redThresholdMin: number;
  atRiskSafetyMarginMin: number;
  batchToDepartureMin: number;
  siteSetupAllowanceMin: number;
  defaultTruckCapacityM3: number;
  plantGeofenceRadiusM: number;
  siteGeofenceRadiusM: number;
  siteReadyReminderLeadMin: number;
  freeWaitingTimeMin: number;
  retarderExtensionMin: number;
  retarderMaxExtensionMin: number;
  smsFallbackDelaySec: number;
  tripCostInr: number;
  stockCountVarianceAlertPct: number;
  stageSlas: StageSlaConfig;
  stageSlaL2GraceMin: number;
}

export interface PlantSettingOverrides {
  shelfLifeMin?: number | null;
  amberThresholdMin?: number | null;
  redThresholdMin?: number | null;
  batchToDepartureMin?: number | null;
  siteSetupAllowanceMin?: number | null;
  defaultTruckCapacityM3?: number | null;
  plantGeofenceRadiusM?: number | null;
  tripCostInr?: number | null;
}

export interface GradeShelfLifeOverrides {
  shelfLifeMin?: number | null;
  amberMin?: number | null;
  redMin?: number | null;
}

export interface ResolvedShelfLife {
  shelfLifeMin: number;
  amberMin: number;
  redMin: number;
  source: "GRADE" | "PLANT" | "COMPANY";
}

export const DEFAULT_COMPANY_SETTINGS: CompanySettings = {
  shelfLifeMin: 120,
  amberThresholdMin: 90,
  redThresholdMin: 105,
  atRiskSafetyMarginMin: 5,
  batchToDepartureMin: 7,
  siteSetupAllowanceMin: 5,
  defaultTruckCapacityM3: 7,
  plantGeofenceRadiusM: 150,
  siteGeofenceRadiusM: 100,
  siteReadyReminderLeadMin: 15,
  freeWaitingTimeMin: 15,
  retarderExtensionMin: 30,
  retarderMaxExtensionMin: 60,
  smsFallbackDelaySec: 60,
  tripCostInr: 1500,
  stockCountVarianceAlertPct: 3,
  stageSlas: { ...DEFAULT_STAGE_SLAS },
  stageSlaL2GraceMin: DEFAULT_STAGE_SLA_L2_GRACE_MIN,
};

export const SHELF_LIFE_VALIDATION_ERROR =
  "Amber must be less than red, and red less than the shelf life.";

export function parseCompanySettings(raw: unknown): CompanySettings {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Partial<CompanySettings>;
  const rawSlas = (obj.stageSlas && typeof obj.stageSlas === "object"
    ? obj.stageSlas
    : {}) as Partial<StageSlaConfig>;
  const stageSlas: StageSlaConfig = { ...DEFAULT_STAGE_SLAS };
  for (const key of SLA_STAGE_KEYS) {
    const v = rawSlas[key];
    if (typeof v === "number" && Number.isFinite(v) && v > 0) {
      stageSlas[key] = v;
    }
  }
  return {
    ...DEFAULT_COMPANY_SETTINGS,
    ...Object.fromEntries(
      Object.entries(obj).filter(([k, v]) => k !== "stageSlas" && v !== undefined && v !== null)
    ),
    stageSlas,
  };
}

/**
 * FR-CFG-03 & FR-CFG-04:
 * If only shelfLifeMin is provided, amber defaults to 75% and red to 87.5% rounded to whole minutes.
 * Validates 0 < amber < red < shelfLife <= 360.
 */
export function normalizeAndValidateShelfLife(input: {
  shelfLifeMin: number;
  amberMin?: number | null;
  redMin?: number | null;
}): { ok: true; shelfLifeMin: number; amberMin: number; redMin: number } | { ok: false; error: string } {
  const shelfLifeMin = Math.round(input.shelfLifeMin);
  const amberMin =
    input.amberMin !== undefined && input.amberMin !== null
      ? Math.round(input.amberMin)
      : Math.round(shelfLifeMin * 0.75);
  const redMin =
    input.redMin !== undefined && input.redMin !== null
      ? Math.round(input.redMin)
      : Math.round(shelfLifeMin * 0.875);

  if (!Number.isFinite(shelfLifeMin) || !Number.isFinite(amberMin) || !Number.isFinite(redMin)) {
    return { ok: false, error: "Shelf life, amber, and red thresholds must be valid numbers." };
  }
  if (amberMin <= 0) {
    return { ok: false, error: "Amber threshold must be greater than 0 minutes." };
  }
  if (shelfLifeMin > 360) {
    return { ok: false, error: "Shelf life must not exceed 360 minutes." };
  }
  if (amberMin >= redMin || redMin >= shelfLifeMin) {
    return { ok: false, error: SHELF_LIFE_VALIDATION_ERROR };
  }

  return { ok: true, shelfLifeMin, amberMin, redMin };
}

/**
 * FR-CFG-02: Grade -> Plant -> Company fallback.
 */
export function resolveEffectiveShelfLife(
  companyRaw: unknown,
  plantOverridesRaw?: unknown,
  gradeOverrides?: GradeShelfLifeOverrides | null
): ResolvedShelfLife {
  const company = parseCompanySettings(companyRaw);
  const plant = (plantOverridesRaw && typeof plantOverridesRaw === "object"
    ? plantOverridesRaw
    : {}) as PlantSettingOverrides;

  if (gradeOverrides?.shelfLifeMin != null) {
    const res = normalizeAndValidateShelfLife({
      shelfLifeMin: gradeOverrides.shelfLifeMin,
      amberMin: gradeOverrides.amberMin,
      redMin: gradeOverrides.redMin,
    });
    if (res.ok) {
      return {
        shelfLifeMin: res.shelfLifeMin,
        amberMin: res.amberMin,
        redMin: res.redMin,
        source: "GRADE",
      };
    }
  }

  if (plant.shelfLifeMin != null) {
    const res = normalizeAndValidateShelfLife({
      shelfLifeMin: plant.shelfLifeMin,
      amberMin: plant.amberThresholdMin,
      redMin: plant.redThresholdMin,
    });
    if (res.ok) {
      return {
        shelfLifeMin: res.shelfLifeMin,
        amberMin: res.amberMin,
        redMin: res.redMin,
        source: "PLANT",
      };
    }
  }

  return {
    shelfLifeMin: company.shelfLifeMin,
    amberMin: company.amberThresholdMin,
    redMin: company.redThresholdMin,
    source: "COMPANY",
  };
}

export function resolvePlantSettings(
  companyRaw: unknown,
  plantOverridesRaw?: unknown
): CompanySettings {
  const company = parseCompanySettings(companyRaw);
  const plant = (plantOverridesRaw && typeof plantOverridesRaw === "object"
    ? plantOverridesRaw
    : {}) as PlantSettingOverrides;

  return {
    ...company,
    shelfLifeMin: plant.shelfLifeMin ?? company.shelfLifeMin,
    amberThresholdMin: plant.amberThresholdMin ?? company.amberThresholdMin,
    redThresholdMin: plant.redThresholdMin ?? company.redThresholdMin,
    batchToDepartureMin: plant.batchToDepartureMin ?? company.batchToDepartureMin,
    siteSetupAllowanceMin: plant.siteSetupAllowanceMin ?? company.siteSetupAllowanceMin,
    defaultTruckCapacityM3: plant.defaultTruckCapacityM3 ?? company.defaultTruckCapacityM3,
    plantGeofenceRadiusM: plant.plantGeofenceRadiusM ?? company.plantGeofenceRadiusM,
    tripCostInr: plant.tripCostInr ?? company.tripCostInr,
  };
}
