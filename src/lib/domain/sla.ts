export type SlaStageKey =
  | "BATCHED"
  | "IN_TRANSIT"
  | "AT_SITE"
  | "POURING"
  | "POURED"
  | "DELIVERED";

export interface StageSlaConfig {
  BATCHED: number;
  IN_TRANSIT: number;
  AT_SITE: number;
  POURING: number;
  POURED: number;
  DELIVERED: number;
}

export const SLA_STAGE_KEYS: SlaStageKey[] = [
  "BATCHED",
  "IN_TRANSIT",
  "AT_SITE",
  "POURING",
  "POURED",
  "DELIVERED",
];

export const DEFAULT_STAGE_SLAS: StageSlaConfig = {
  BATCHED: 15,
  IN_TRANSIT: 45,
  AT_SITE: 20,
  POURING: 45,
  POURED: 15,
  DELIVERED: 45,
};

export const DEFAULT_STAGE_SLA_L2_GRACE_MIN = 15;

export const STAGE_SLA_LABELS: Record<SlaStageKey, string> = {
  BATCHED: "Batched → Leave Plant",
  IN_TRANSIT: "On the Way → Reach Site",
  AT_SITE: "Reached Site → Start Pour",
  POURING: "Pouring → End Pour",
  POURED: "Pour Done → Delivery Slip",
  DELIVERED: "Delivered → Back at Plant",
};

export interface StageSlaLoadInput {
  status: string;
  batchTime?: Date | null;
  leftPlantAt?: Date | null;
  reachedSiteAt?: Date | null;
  pourStartedAt?: Date | null;
  pourEndedAt?: Date | null;
  deliveredAt?: Date | null;
}

export type SlaEscalationLevel = "OK" | "LEVEL_1" | "LEVEL_2";

export interface StageSlaEvaluation {
  stage: SlaStageKey;
  stageLabel: string;
  enteredAt: Date;
  slaMin: number;
  l2ThresholdMin: number;
  elapsedMin: number;
  overdueMin: number;
  level: SlaEscalationLevel;
}

export function getStageEnteredAt(load: StageSlaLoadInput): Date | null {
  switch (load.status) {
    case "BATCHED":
      return load.batchTime ?? null;
    case "IN_TRANSIT":
      return load.leftPlantAt ?? load.batchTime ?? null;
    case "AT_SITE":
      return load.reachedSiteAt ?? null;
    case "POURING":
      return load.pourStartedAt ?? null;
    case "POURED":
      return load.pourEndedAt ?? null;
    case "DELIVERED":
      return load.deliveredAt ?? null;
    default:
      return null;
  }
}

export function normalizeAndValidateStageSlas(input: {
  stageSlas?: Partial<Record<SlaStageKey, number>> | null;
  stageSlaL2GraceMin?: number | null;
}):
  | { ok: true; stageSlas: StageSlaConfig; stageSlaL2GraceMin: number }
  | { ok: false; error: string } {
  const merged: StageSlaConfig = { ...DEFAULT_STAGE_SLAS };
  for (const key of SLA_STAGE_KEYS) {
    const raw = input.stageSlas?.[key];
    if (raw !== undefined && raw !== null) {
      const val = Math.round(Number(raw));
      if (!Number.isFinite(val) || val < 1 || val > 480) {
        return {
          ok: false,
          error: `SLA for ${STAGE_SLA_LABELS[key]} must be between 1 and 480 minutes.`,
        };
      }
      merged[key] = val;
    }
  }

  const rawGrace = input.stageSlaL2GraceMin;
  const grace =
    rawGrace !== undefined && rawGrace !== null
      ? Math.round(Number(rawGrace))
      : DEFAULT_STAGE_SLA_L2_GRACE_MIN;
  if (!Number.isFinite(grace) || grace < 1 || grace > 240) {
    return {
      ok: false,
      error: "Level 2 (MD) escalation delay must be between 1 and 240 minutes.",
    };
  }

  return { ok: true, stageSlas: merged, stageSlaL2GraceMin: grace };
}

/**
 * Evaluates a load's current stage SLA status:
 * - OK: elapsedMin < slaMin
 * - LEVEL_1 (Plant Officer & Field Officer): slaMin <= elapsedMin < slaMin + stageSlaL2GraceMin
 * - LEVEL_2 (MD): elapsedMin >= slaMin + stageSlaL2GraceMin
 */
export function evaluateStageSla(params: {
  load: StageSlaLoadInput;
  stageSlas: StageSlaConfig;
  stageSlaL2GraceMin: number;
  now?: Date;
}): StageSlaEvaluation | null {
  const { load, stageSlas, stageSlaL2GraceMin } = params;
  if (!SLA_STAGE_KEYS.includes(load.status as SlaStageKey)) {
    return null;
  }
  const stage = load.status as SlaStageKey;
  const enteredAt = getStageEnteredAt(load);
  if (!enteredAt) return null;

  const now = params.now ?? new Date();
  const elapsedMin = Math.max(0, Math.floor((now.getTime() - enteredAt.getTime()) / 60000));
  const slaMin = stageSlas[stage];
  const l2ThresholdMin = slaMin + stageSlaL2GraceMin;
  const overdueMin = Math.max(0, elapsedMin - slaMin);

  let level: SlaEscalationLevel = "OK";
  if (elapsedMin >= l2ThresholdMin) {
    level = "LEVEL_2";
  } else if (elapsedMin >= slaMin) {
    level = "LEVEL_1";
  }

  return {
    stage,
    stageLabel: STAGE_SLA_LABELS[stage],
    enteredAt,
    slaMin,
    l2ThresholdMin,
    elapsedMin,
    overdueMin,
    level,
  };
}
