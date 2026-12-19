import type { LoadStatus, SiteStatus } from "@prisma/client";

export interface AtRiskInput {
  status: LoadStatus;
  siteStatus: SiteStatus;
  batchTime: Date | null;
  effectiveShelfLifeMin: number;
  safetyMarginMin: number;
  batchToDepartureMin: number;
  travelTimeMin: number;
  liveEtaMin?: number | null;
  loadQtyM3: number;
  pourRateM3PerHr: number;
  previousLoadAtSitePredictedPourEnd?: Date | null;
  now?: Date;
}

export interface AtRiskResult {
  predictedArrivalAt: Date | null;
  predictedPourStartAt: Date | null;
  predictedPourEndAt: Date | null;
  shelfLifeLimitAt: Date | null;
  isAtRisk: boolean;
  reason?: "PREDICTED_EXPIRY" | "SITE_ON_HOLD";
}

/**
 * Rule 10.1: Predicted pour end and at-risk rule.
 */
export function evaluateAtRisk(input: AtRiskInput): AtRiskResult {
  const now = input.now ?? new Date();
  if (!input.batchTime) {
    return {
      predictedArrivalAt: null,
      predictedPourStartAt: null,
      predictedPourEndAt: null,
      shelfLifeLimitAt: null,
      isAtRisk: false,
    };
  }

  const activeForRisk: LoadStatus[] = ["BATCHED", "IN_TRANSIT", "AT_SITE", "POURING"];
  if (!activeForRisk.includes(input.status)) {
    return {
      predictedArrivalAt: null,
      predictedPourStartAt: null,
      predictedPourEndAt: null,
      shelfLifeLimitAt: null,
      isAtRisk: false,
    };
  }

  let predictedArrivalAt: Date;
  if (input.status === "BATCHED") {
    const depTime = Math.max(
      now.getTime(),
      input.batchTime.getTime() + input.batchToDepartureMin * 60000
    );
    predictedArrivalAt = new Date(depTime + input.travelTimeMin * 60000);
  } else if (input.status === "IN_TRANSIT") {
    const eta = input.liveEtaMin ?? input.travelTimeMin;
    predictedArrivalAt = new Date(now.getTime() + eta * 60000);
  } else {
    // AT_SITE or POURING
    predictedArrivalAt = now;
  }

  const prevEndMs = input.previousLoadAtSitePredictedPourEnd?.getTime() ?? 0;
  const predictedPourStartAt = new Date(Math.max(predictedArrivalAt.getTime(), prevEndMs));
  const unloadingMin = (input.loadQtyM3 / input.pourRateM3PerHr) * 60;
  const predictedPourEndAt = new Date(predictedPourStartAt.getTime() + unloadingMin * 60000);

  const shelfLifeLimitAt = new Date(
    input.batchTime.getTime() +
      (input.effectiveShelfLifeMin - input.safetyMarginMin) * 60000
  );

  if (
    input.siteStatus === "HOLD" &&
    (input.status === "BATCHED" || input.status === "IN_TRANSIT" || input.status === "AT_SITE")
  ) {
    return {
      predictedArrivalAt,
      predictedPourStartAt,
      predictedPourEndAt,
      shelfLifeLimitAt,
      isAtRisk: true,
      reason: "SITE_ON_HOLD",
    };
  }

  const isAtRisk = predictedPourEndAt.getTime() > shelfLifeLimitAt.getTime();
  return {
    predictedArrivalAt,
    predictedPourStartAt,
    predictedPourEndAt,
    shelfLifeLimitAt,
    isAtRisk,
    reason: isAtRisk ? "PREDICTED_EXPIRY" : undefined,
  };
}

export interface DiversionCandidateInput {
  orderId: string;
  orderNo: string;
  customerName: string;
  siteName: string;
  gradeId: string;
  siteStatus: SiteStatus;
  pourRateM3PerHr: number;
  etaMin: number;
  remainingQtyM3: number;
}

export interface DiversionCandidateResult {
  orderId: string;
  orderNo: string;
  customerName: string;
  siteName: string;
  etaMin: number;
  shelfLifeLeftOnArrivalMin: number;
  marginAfterPourMin: number;
}

/**
 * Rule 10.2 & FR-SLF-05:
 * now + ETA + loadQty / candidatePourRate * 60 <= batchTime + shelfLife - safetyMargin
 * Sorted by ETA ascending, max 5 candidates.
 */
export function rankDiversionCandidates(params: {
  sourceOrderId: string;
  gradeId: string;
  loadQtyM3: number;
  batchTime: Date;
  effectiveShelfLifeMin: number;
  safetyMarginMin: number;
  candidates: DiversionCandidateInput[];
  now?: Date;
}): DiversionCandidateResult[] {
  const now = params.now ?? new Date();
  const limitMs =
    params.batchTime.getTime() +
    (params.effectiveShelfLifeMin - params.safetyMarginMin) * 60000;
  const expiryMs = params.batchTime.getTime() + params.effectiveShelfLifeMin * 60000;

  const eligible: DiversionCandidateResult[] = [];

  for (const c of params.candidates) {
    if (c.orderId === params.sourceOrderId) continue;
    if (c.gradeId !== params.gradeId) continue;
    if (c.siteStatus !== "READY") continue;
    if (c.remainingQtyM3 <= 0) continue;

    const arrivalMs = now.getTime() + c.etaMin * 60000;
    const unloadMin = (params.loadQtyM3 / c.pourRateM3PerHr) * 60;
    const pourEndMs = arrivalMs + unloadMin * 60000;

    if (pourEndMs <= limitMs) {
      eligible.push({
        orderId: c.orderId,
        orderNo: c.orderNo,
        customerName: c.customerName,
        siteName: c.siteName,
        etaMin: Math.round(c.etaMin),
        shelfLifeLeftOnArrivalMin: Math.max(0, Math.round((expiryMs - arrivalMs) / 60000)),
        marginAfterPourMin: Math.round((limitMs - pourEndMs) / 60000),
      });
    }
  }

  return eligible.sort((a, b) => a.etaMin - b.etaMin).slice(0, 5);
}

/**
 * FR-SLF-07: Retarder approval moves shelf life and thresholds by approved extension (max cumulative 60).
 */
export function applyRetarderExtension(params: {
  currentShelfLifeMin: number;
  currentAmberMin: number;
  currentRedMin: number;
  existingExtensionMin: number;
  requestedExtensionMin: number;
  maxTotalExtensionMin?: number;
}): {
  ok: true;
  newShelfLifeMin: number;
  newAmberMin: number;
  newRedMin: number;
  totalExtensionMin: number;
} | { ok: false; error: string } {
  const maxExt = params.maxTotalExtensionMin ?? 60;
  if (params.requestedExtensionMin <= 0) {
    return { ok: false, error: "Extension must be positive." };
  }
  const totalExtensionMin = params.existingExtensionMin + params.requestedExtensionMin;
  if (totalExtensionMin > maxExt) {
    return {
      ok: false,
      error: `Total retarder extension cannot exceed ${maxExt} minutes (already extended by ${params.existingExtensionMin} min).`,
    };
  }
  return {
    ok: true,
    newShelfLifeMin: params.currentShelfLifeMin + params.requestedExtensionMin,
    newAmberMin: params.currentAmberMin + params.requestedExtensionMin,
    newRedMin: params.currentRedMin + params.requestedExtensionMin,
    totalExtensionMin,
  };
}

/**
 * Rule 10.3: Rejection cost
 */
export function calculateRejectionCost(params: {
  rejectedQtyM3: number;
  gradeMaterialCostPerM3: number;
  tripCostInr: number;
}): { materialCostInr: number; tripCostInr: number; totalCostInr: number } {
  const materialCostInr = Math.round(params.rejectedQtyM3 * params.gradeMaterialCostPerM3 * 100) / 100;
  const tripCostInr = Math.round(params.tripCostInr * 100) / 100;
  return {
    materialCostInr,
    tripCostInr,
    totalCostInr: Math.round((materialCostInr + tripCostInr) * 100) / 100,
  };
}
