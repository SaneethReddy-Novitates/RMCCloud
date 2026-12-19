import type { AgeState, LoadStatus, OrderStatus, SiteStatus } from "@prisma/client";

export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  SCHEDULED: ["IN_PROGRESS", "ON_HOLD", "CANCELLED"],
  IN_PROGRESS: ["ON_HOLD", "COMPLETED", "SHORT_CLOSED"],
  ON_HOLD: ["SCHEDULED", "IN_PROGRESS", "CANCELLED", "SHORT_CLOSED"],
  COMPLETED: [],
  SHORT_CLOSED: [],
  CANCELLED: [],
};

export const SITE_TRANSITIONS: Record<SiteStatus, SiteStatus[]> = {
  UNKNOWN: ["READY", "HOLD"],
  READY: ["HOLD", "READY"],
  HOLD: ["READY", "HOLD"],
};

export const LOAD_TRANSITIONS: Record<LoadStatus, LoadStatus[]> = {
  PLANNED: ["QUEUED", "BATCHED", "CANCELLED"],
  QUEUED: ["PLANNED", "BATCHED", "CANCELLED"],
  BATCHED: ["IN_TRANSIT", "DIVERTED", "REJECTED"],
  IN_TRANSIT: ["AT_SITE", "DIVERTED", "REJECTED"],
  AT_SITE: ["POURING", "DIVERTED", "REJECTED"],
  POURING: ["POURED", "REJECTED"],
  POURED: ["DELIVERED"],
  DELIVERED: ["RETURNED"],
  RETURNED: [],
  DIVERTED: [],
  REJECTED: [],
  CANCELLED: [],
};

export const FINAL_LOAD_STATUSES: LoadStatus[] = [
  "RETURNED",
  "DIVERTED",
  "REJECTED",
  "CANCELLED",
];

export const ACTIVE_CLOCK_LOAD_STATUSES: LoadStatus[] = [
  "BATCHED",
  "IN_TRANSIT",
  "AT_SITE",
  "POURING",
];

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from]?.includes(to) ?? false;
}

export function canTransitionLoad(from: LoadStatus, to: LoadStatus): boolean {
  return LOAD_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertOrderTransition(from: OrderStatus, to: OrderStatus): void {
  if (!canTransitionOrder(from, to)) {
    throw new Error(`Cannot change order status from ${from} to ${to}. Current status is ${from}.`);
  }
}

export function assertLoadTransition(from: LoadStatus, to: LoadStatus): void {
  if (!canTransitionLoad(from, to)) {
    throw new Error(`Cannot change load status from ${from} to ${to}. Current status is ${from}.`);
  }
}

/**
 * FR-LIF-03: Concrete age and colour calculated from batchTime and fixed thresholds.
 * Colour freezes when pour ends (ageFrozenAt).
 */
export function computeConcreteAge(params: {
  batchTime: Date | null;
  effectiveAmberMin: number | null;
  effectiveRedMin: number | null;
  effectiveShelfLifeMin: number | null;
  ageFrozenAt?: Date | null;
  now?: Date;
}): { ageMin: number; remainingMin: number; ageState: AgeState } {
  const { batchTime, ageFrozenAt } = params;
  const amber = params.effectiveAmberMin ?? 90;
  const red = params.effectiveRedMin ?? 105;
  const shelfLife = params.effectiveShelfLifeMin ?? 120;

  if (!batchTime) {
    return { ageMin: 0, remainingMin: shelfLife, ageState: "GREEN" };
  }

  const refTime = ageFrozenAt ?? params.now ?? new Date();
  const ageMin = Math.max(0, Math.floor((refTime.getTime() - batchTime.getTime()) / 60000));
  const remainingMin = shelfLife - ageMin;

  let ageState: AgeState = "GREEN";
  if (ageMin >= shelfLife) {
    ageState = "EXPIRED";
  } else if (ageMin >= red) {
    ageState = "RED";
  } else if (ageMin >= amber) {
    ageState = "AMBER";
  }

  return { ageMin, remainingMin, ageState };
}

export interface SiteReadyChecks {
  pumpReady: boolean;
  accessClear: boolean;
  labourPresent: boolean;
}

export const SITE_HOLD_REASONS = [
  "PUMP_NOT_READY",
  "SLAB_NOT_READY",
  "LABOUR_UNAVAILABLE",
  "ACCESS_BLOCKED",
  "CUSTOMER_REQUEST",
  "OTHER",
] as const;

export type SiteHoldReason = (typeof SITE_HOLD_REASONS)[number];

export function validateSiteReadyChecks(checks: Partial<SiteReadyChecks> | null | undefined): {
  ok: boolean;
  error?: string;
} {
  if (!checks || !checks.pumpReady || !checks.accessClear || !checks.labourPresent) {
    return {
      ok: false,
      error:
        "All three checks must be confirmed before marking Site Ready: pump set up (or not required), access clear, and labour present.",
    };
  }
  return { ok: true };
}
