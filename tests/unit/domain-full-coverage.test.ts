import { describe, it, expect } from "vitest";
import {
  haversineDistanceMeters,
  estimateTravelMinutes,
  detectGeofenceTransition,
  mergeStageTimestamp,
  normalizeEventTimestamp,
  calculateWaitingTime,
} from "@/lib/domain/geofence";
import {
  canTransitionOrder,
  canTransitionLoad,
  assertOrderTransition,
  assertLoadTransition,
  computeConcreteAge,
  validateSiteReadyChecks,
  FINAL_LOAD_STATUSES,
  ACTIVE_CLOCK_LOAD_STATUSES,
  SITE_TRANSITIONS,
  SITE_HOLD_REASONS,
} from "@/lib/domain/lifecycles";
import {
  calculateFeasibility,
  generateLoadPlan,
  calculateRecommendedBatchTime,
  replanQuantitiesForTruckCapacity,
} from "@/lib/domain/planning";
import {
  DEFAULT_COMPANY_SETTINGS,
  parseCompanySettings,
  normalizeAndValidateShelfLife,
  resolveEffectiveShelfLife,
  resolvePlantSettings,
  SHELF_LIFE_VALIDATION_ERROR,
} from "@/lib/domain/settings";
import {
  DEFAULT_STAGE_SLAS,
  DEFAULT_STAGE_SLA_L2_GRACE_MIN,
  evaluateStageSla,
  getStageEnteredAt,
  normalizeAndValidateStageSlas,
} from "@/lib/domain/sla";
import {
  evaluateAtRisk,
  rankDiversionCandidates,
  applyRetarderExtension,
  calculateRejectionCost,
} from "@/lib/domain/shelf-life";
import {
  evaluateStockShortage,
  evaluateStockCountLine,
  calculateDaysOfCover,
} from "@/lib/domain/stock";
import {
  hasRole,
  isGlobalScope,
  canPerform,
  canAccessPlant,
  getPlantScopeFilter,
  type Action,
} from "@/lib/auth/rbac";
import {
  renderNotificationText,
  CRITICAL_EVENTS,
  MOBILE_UI_LABELS,
} from "@/lib/i18n/messages";
import {
  formatRole,
  formatRoles,
  formatLoadStatus,
  formatSiteStatus,
  formatHoldReason,
} from "@/lib/ui/labels";

describe("Full Branch & Edge Coverage — Geofence", () => {
  const plant = { lat: 17.537, lng: 78.484, radius: 150 };
  const site = { lat: 17.484, lng: 78.399, radius: 100 };

  it("haversineDistanceMeters returns 0 for identical points and accurate distance for Hyderabad coords", () => {
    expect(haversineDistanceMeters(plant.lat, plant.lng, plant.lat, plant.lng)).toBe(0);
    const dist = haversineDistanceMeters(plant.lat, plant.lng, site.lat, site.lng);
    expect(dist).toBeGreaterThan(10000);
    expect(dist).toBeLessThan(12000);
  });

  it("estimateTravelMinutes enforces minimum 1 minute and supports custom speed", () => {
    expect(estimateTravelMinutes(plant.lat, plant.lng, plant.lat, plant.lng)).toBe(1);
    const eta = estimateTravelMinutes(plant.lat, plant.lng, site.lat, site.lng, 30);
    expect(eta).toBeGreaterThan(20);
  });

  it("detectGeofenceTransition covers all transitions and no-op states", () => {
    const base = {
      plantLat: plant.lat,
      plantLng: plant.lng,
      plantRadiusM: plant.radius,
      siteLat: site.lat,
      siteLng: site.lng,
      siteRadiusM: site.radius,
      leftPlantAt: null as Date | null,
      reachedSiteAt: null as Date | null,
      leftSiteAt: null as Date | null,
      returnedAt: null as Date | null,
    };

    // BATCHED inside plant -> null
    expect(detectGeofenceTransition({ ...base, status: "BATCHED", lat: plant.lat, lng: plant.lng })).toBeNull();
    // BATCHED outside plant -> LEFT_PLANT
    expect(detectGeofenceTransition({ ...base, status: "BATCHED", lat: 17.51, lng: 78.45 })).toBe("LEFT_PLANT");
    // IN_TRANSIT with leftPlantAt inside site -> REACHED_SITE
    expect(
      detectGeofenceTransition({
        ...base,
        status: "IN_TRANSIT",
        lat: site.lat,
        lng: site.lng,
        leftPlantAt: new Date("2026-12-17T07:00:00Z"),
      })
    ).toBe("REACHED_SITE");
    // IN_TRANSIT outside site -> null
    expect(
      detectGeofenceTransition({
        ...base,
        status: "IN_TRANSIT",
        lat: 17.51,
        lng: 78.45,
        leftPlantAt: new Date("2026-12-17T07:00:00Z"),
      })
    ).toBeNull();
    // DELIVERED leaving site -> LEFT_SITE
    expect(
      detectGeofenceTransition({
        ...base,
        status: "DELIVERED",
        lat: 17.51,
        lng: 78.45,
      })
    ).toBe("LEFT_SITE");
    // DELIVERED still inside site -> null
    expect(
      detectGeofenceTransition({
        ...base,
        status: "DELIVERED",
        lat: site.lat,
        lng: site.lng,
      })
    ).toBeNull();
    // REJECTED with leftSiteAt back inside plant -> BACK_AT_PLANT
    expect(
      detectGeofenceTransition({
        ...base,
        status: "REJECTED",
        lat: plant.lat,
        lng: plant.lng,
        leftSiteAt: new Date("2026-12-17T08:00:00Z"),
      })
    ).toBe("BACK_AT_PLANT");
    // DELIVERED already returned -> null
    expect(
      detectGeofenceTransition({
        ...base,
        status: "DELIVERED",
        lat: plant.lat,
        lng: plant.lng,
        leftSiteAt: new Date("2026-12-17T08:00:00Z"),
        returnedAt: new Date("2026-12-17T08:30:00Z"),
      })
    ).toBeNull();
  });

  it("mergeStageTimestamp handles null existing, earlier existing, and earlier incoming", () => {
    const t1 = new Date("2026-12-17T07:00:00Z");
    const t2 = new Date("2026-12-17T07:05:00Z");
    expect(mergeStageTimestamp(null, t1)).toEqual(t1);
    expect(mergeStageTimestamp(t1, t2)).toEqual(t1);
    expect(mergeStageTimestamp(t2, t1)).toEqual(t1);
  });

  it("normalizeEventTimestamp handles missing, invalid, within tolerance, and skewed timestamps", () => {
    const now = new Date("2026-12-17T08:00:00Z");
    expect(normalizeEventTimestamp(null, now)).toEqual({ effectiveTime: now, clockSkewFlag: false });
    expect(normalizeEventTimestamp(new Date("invalid"), now)).toEqual({ effectiveTime: now, clockSkewFlag: false });
    const ok = new Date("2026-12-17T07:55:00Z");
    expect(normalizeEventTimestamp(ok, now)).toEqual({ effectiveTime: ok, clockSkewFlag: false });
    const skewed = new Date("2026-12-17T07:45:00Z");
    expect(normalizeEventTimestamp(skewed, now)).toEqual({ effectiveTime: now, clockSkewFlag: true });
    // Default serverNow parameter branch
    const defaultNowRes = normalizeEventTimestamp(undefined);
    expect(defaultNowRes.clockSkewFlag).toBe(false);
  });

  it("calculateWaitingTime handles missing timestamps, negative diff, and within free window", () => {
    expect(calculateWaitingTime({ reachedSiteAt: null, pourStartedAt: null, freeWaitingTimeMin: 15 })).toEqual({
      waitingMin: 0,
      billableWaitingMin: 0,
    });
    expect(
      calculateWaitingTime({
        reachedSiteAt: new Date("2026-12-17T07:20:00Z"),
        pourStartedAt: new Date("2026-12-17T07:10:00Z"),
        freeWaitingTimeMin: 15,
      })
    ).toEqual({ waitingMin: 0, billableWaitingMin: 0 });
    expect(
      calculateWaitingTime({
        reachedSiteAt: new Date("2026-12-17T07:00:00Z"),
        pourStartedAt: new Date("2026-12-17T07:10:00Z"),
        freeWaitingTimeMin: 15,
      })
    ).toEqual({ waitingMin: 10, billableWaitingMin: 0 });
  });
});

describe("Full Branch & Edge Coverage — Lifecycles", () => {
  it("order & load transitions allow valid and reject invalid states", () => {
    expect(canTransitionOrder("SCHEDULED", "IN_PROGRESS")).toBe(true);
    expect(canTransitionOrder("COMPLETED", "IN_PROGRESS")).toBe(false);
    expect(canTransitionOrder("INVALID" as never, "IN_PROGRESS")).toBe(false);
    expect(() => assertOrderTransition("SCHEDULED", "IN_PROGRESS")).not.toThrow();
    expect(() => assertOrderTransition("COMPLETED", "CANCELLED")).toThrow(/Cannot change order status/);

    expect(canTransitionLoad("PLANNED", "BATCHED")).toBe(true);
    expect(canTransitionLoad("RETURNED", "BATCHED")).toBe(false);
    expect(canTransitionLoad("INVALID" as never, "BATCHED")).toBe(false);
    expect(() => assertLoadTransition("BATCHED", "IN_TRANSIT")).not.toThrow();
    expect(() => assertLoadTransition("DELIVERED", "POURING")).toThrow(/Cannot change load status/);

    expect(FINAL_LOAD_STATUSES).toContain("RETURNED");
    expect(ACTIVE_CLOCK_LOAD_STATUSES).toContain("POURING");
    expect(SITE_TRANSITIONS.UNKNOWN).toEqual(["READY", "HOLD"]);
    expect(SITE_HOLD_REASONS).toContain("PUMP_NOT_READY");
  });

  it("computeConcreteAge handles null batchTime, frozen age, defaults, and GREEN state", () => {
    expect(
      computeConcreteAge({
        batchTime: null,
        effectiveAmberMin: null,
        effectiveRedMin: null,
        effectiveShelfLifeMin: null,
      })
    ).toEqual({ ageMin: 0, remainingMin: 120, ageState: "GREEN" });

    const batch = new Date("2026-12-17T06:00:00Z");
    const frozen = new Date("2026-12-17T06:45:00Z");
    expect(
      computeConcreteAge({
        batchTime: batch,
        effectiveAmberMin: 90,
        effectiveRedMin: 105,
        effectiveShelfLifeMin: 120,
        ageFrozenAt: frozen,
        now: new Date("2026-12-17T10:00:00Z"),
      })
    ).toEqual({ ageMin: 45, remainingMin: 75, ageState: "GREEN" });

    // Default now parameter when both ageFrozenAt and now omitted
    const recent = new Date(Date.now() - 5 * 60000);
    const live = computeConcreteAge({
      batchTime: recent,
      effectiveAmberMin: 90,
      effectiveRedMin: 105,
      effectiveShelfLifeMin: 120,
    });
    expect(live.ageState).toBe("GREEN");
  });

  it("validateSiteReadyChecks rejects null, undefined, and partial checks", () => {
    expect(validateSiteReadyChecks(null).ok).toBe(false);
    expect(validateSiteReadyChecks(undefined).ok).toBe(false);
    expect(validateSiteReadyChecks({ pumpReady: false, accessClear: true, labourPresent: true }).ok).toBe(false);
    expect(validateSiteReadyChecks({ pumpReady: true, accessClear: false, labourPresent: true }).ok).toBe(false);
    expect(validateSiteReadyChecks({ pumpReady: true, accessClear: true, labourPresent: true }).ok).toBe(true);
  });
});

describe("Full Branch & Edge Coverage — Planning", () => {
  it("generateLoadPlan returns [] for non-positive or non-finite inputs", () => {
    const base = {
      orderedQtyM3: 10,
      defaultTruckCapacityM3: 7,
      pourStartAt: new Date("2026-12-17T07:00:00Z"),
      pourRateM3PerHr: 21,
      travelTimeMin: 20,
      batchToDepartureMin: 7,
    };
    expect(generateLoadPlan({ ...base, orderedQtyM3: 0 })).toEqual([]);
    expect(generateLoadPlan({ ...base, orderedQtyM3: Number.NaN })).toEqual([]);
    expect(generateLoadPlan({ ...base, defaultTruckCapacityM3: 0 })).toEqual([]);
    expect(generateLoadPlan({ ...base, pourRateM3PerHr: -5 })).toEqual([]);
  });

  it("calculateRecommendedBatchTime covers load 1, no previous end, and faster previous pour", () => {
    const planned = new Date("2026-12-17T07:00:00Z");
    expect(
      calculateRecommendedBatchTime({
        sequenceNo: 1,
        plannedBatchAt: planned,
        previousLoadPredictedPourEnd: new Date("2026-12-17T09:00:00Z"),
        loadQtyM3: 7,
        pourRateM3PerHr: 21,
        travelTimeMin: 20,
        batchToDepartureMin: 7,
      })
    ).toEqual(planned);

    expect(
      calculateRecommendedBatchTime({
        sequenceNo: 2,
        plannedBatchAt: planned,
        previousLoadPredictedPourEnd: null,
        loadQtyM3: 7,
        pourRateM3PerHr: 21,
        travelTimeMin: 20,
        batchToDepartureMin: 7,
      })
    ).toEqual(planned);

    // Earlier previous pour end keeps plannedBatchAt
    expect(
      calculateRecommendedBatchTime({
        sequenceNo: 2,
        plannedBatchAt: planned,
        previousLoadPredictedPourEnd: new Date("2026-12-17T07:10:00Z"),
        loadQtyM3: 7,
        pourRateM3PerHr: 21,
        travelTimeMin: 20,
        batchToDepartureMin: 7,
      })
    ).toEqual(planned);
  });

  it("replanQuantitiesForTruckCapacity handles out-of-bounds index and exact-fit capacity", () => {
    expect(
      replanQuantitiesForTruckCapacity({
        targetLoadIndex: -1,
        unbatchedQuantities: [7, 7],
        assignedTruckCapacityM3: 6,
        defaultTruckCapacityM3: 7,
      })
    ).toEqual([7, 7]);
    expect(
      replanQuantitiesForTruckCapacity({
        targetLoadIndex: 5,
        unbatchedQuantities: [7, 7],
        assignedTruckCapacityM3: 6,
        defaultTruckCapacityM3: 7,
      })
    ).toEqual([7, 7]);
    expect(
      replanQuantitiesForTruckCapacity({
        targetLoadIndex: 1,
        unbatchedQuantities: [7, 4],
        assignedTruckCapacityM3: 8,
        defaultTruckCapacityM3: 7,
      })
    ).toEqual([7, 4]);
  });

  it("calculateFeasibility exact boundary equals shelfLifeMin is FEASIBLE", () => {
    const res = calculateFeasibility({
      defaultTruckCapacityM3: 7,
      pourRateM3PerHr: 21, // 20 min unload
      travelTimeMin: 88,
      batchToDepartureMin: 7,
      siteSetupAllowanceMin: 5,
      shelfLifeMin: 120,
    });
    expect(res.neededMin).toBe(120);
    expect(res.status).toBe("FEASIBLE");
    expect(res.marginMin).toBe(0);
  });
});

describe("Full Branch & Edge Coverage — Settings", () => {
  it("parseCompanySettings handles non-objects, nulls, and partial overrides", () => {
    expect(parseCompanySettings(null)).toEqual(DEFAULT_COMPANY_SETTINGS);
    expect(parseCompanySettings("bad")).toEqual(DEFAULT_COMPANY_SETTINGS);
    expect(parseCompanySettings({ shelfLifeMin: 150, amberThresholdMin: null })).toMatchObject({
      shelfLifeMin: 150,
      amberThresholdMin: DEFAULT_COMPANY_SETTINGS.amberThresholdMin,
    });
  });

  it("normalizeAndValidateShelfLife validates all invalid cases", () => {
    expect(normalizeAndValidateShelfLife({ shelfLifeMin: Number.NaN }).ok).toBe(false);
    expect(normalizeAndValidateShelfLife({ shelfLifeMin: 120, amberMin: 0, redMin: 90 }).ok).toBe(false);
    expect(normalizeAndValidateShelfLife({ shelfLifeMin: 361, amberMin: 200, redMin: 300 }).ok).toBe(false);
    const rev = normalizeAndValidateShelfLife({ shelfLifeMin: 120, amberMin: 90, redMin: 120 });
    expect(rev).toEqual({ ok: false, error: SHELF_LIFE_VALIDATION_ERROR });
  });

  it("resolveEffectiveShelfLife resolves GRADE -> PLANT -> COMPANY and skips invalid overrides", () => {
    expect(
      resolveEffectiveShelfLife(
        DEFAULT_COMPANY_SETTINGS,
        { shelfLifeMin: 90 },
        { shelfLifeMin: 60, amberMin: 40, redMin: 50 }
      )
    ).toEqual({ shelfLifeMin: 60, amberMin: 40, redMin: 50, source: "GRADE" });

    // Invalid grade override falls back to plant
    expect(
      resolveEffectiveShelfLife(
        DEFAULT_COMPANY_SETTINGS,
        { shelfLifeMin: 90, amberThresholdMin: 65, redThresholdMin: 80 },
        { shelfLifeMin: 90, amberMin: 85, redMin: 80 }
      )
    ).toEqual({ shelfLifeMin: 90, amberMin: 65, redMin: 80, source: "PLANT" });

    // Invalid plant override falls back to company
    expect(
      resolveEffectiveShelfLife(
        DEFAULT_COMPANY_SETTINGS,
        { shelfLifeMin: 500 },
        null
      )
    ).toEqual({ shelfLifeMin: 120, amberMin: 90, redMin: 105, source: "COMPANY" });

    // Non-object plant override
    expect(resolveEffectiveShelfLife(DEFAULT_COMPANY_SETTINGS, "bad", null).source).toBe("COMPANY");
  });

  it("resolvePlantSettings merges plant overrides and handles missing/invalid overrides", () => {
    const merged = resolvePlantSettings(DEFAULT_COMPANY_SETTINGS, {
      shelfLifeMin: 100,
      defaultTruckCapacityM3: 6,
      tripCostInr: 1800,
    });
    expect(merged.shelfLifeMin).toBe(100);
    expect(merged.defaultTruckCapacityM3).toBe(6);
    expect(merged.tripCostInr).toBe(1800);
    expect(merged.freeWaitingTimeMin).toBe(DEFAULT_COMPANY_SETTINGS.freeWaitingTimeMin);

    expect(resolvePlantSettings(DEFAULT_COMPANY_SETTINGS, null)).toEqual(DEFAULT_COMPANY_SETTINGS);
  });
});

describe("Full Branch & Edge Coverage — Shelf Life, Diversion & Retarder", () => {
  it("evaluateAtRisk covers null batchTime, inactive status, BATCHED, IN_TRANSIT fallback ETA, AT_SITE, SITE_ON_HOLD, and safe load", () => {
    const batch = new Date("2026-12-17T06:30:00Z");
    const base = {
      status: "BATCHED" as const,
      siteStatus: "READY" as const,
      batchTime: batch,
      effectiveShelfLifeMin: 120,
      safetyMarginMin: 5,
      batchToDepartureMin: 7,
      travelTimeMin: 20,
      loadQtyM3: 7,
      pourRateM3PerHr: 30,
      now: new Date("2026-12-17T06:35:00Z"),
    };

    expect(evaluateAtRisk({ ...base, batchTime: null }).isAtRisk).toBe(false);
    expect(evaluateAtRisk({ ...base, status: "DELIVERED" }).isAtRisk).toBe(false);

    // Safe BATCHED
    const batchedSafe = evaluateAtRisk(base);
    expect(batchedSafe.isAtRisk).toBe(false);
    expect(batchedSafe.reason).toBeUndefined();

    // SITE_ON_HOLD triggers at-risk immediately for BATCHED, IN_TRANSIT, AT_SITE, but NOT POURING
    const hold = evaluateAtRisk({ ...base, siteStatus: "HOLD" });
    expect(hold.isAtRisk).toBe(true);
    expect(hold.reason).toBe("SITE_ON_HOLD");
    expect(evaluateAtRisk({ ...base, status: "IN_TRANSIT", siteStatus: "HOLD" }).reason).toBe("SITE_ON_HOLD");
    expect(evaluateAtRisk({ ...base, status: "AT_SITE", siteStatus: "HOLD" }).reason).toBe("SITE_ON_HOLD");
    expect(evaluateAtRisk({ ...base, status: "POURING", siteStatus: "HOLD" }).isAtRisk).toBe(false);

    // IN_TRANSIT with null liveEtaMin falls back to travelTimeMin
    const inTransit = evaluateAtRisk({ ...base, status: "IN_TRANSIT", liveEtaMin: null });
    expect(inTransit.isAtRisk).toBe(false);

    // AT_SITE queued behind previous load
    const atSite = evaluateAtRisk({
      ...base,
      status: "AT_SITE",
      previousLoadAtSitePredictedPourEnd: new Date("2026-12-17T08:20:00Z"),
    });
    expect(atSite.isAtRisk).toBe(true);
    expect(atSite.reason).toBe("PREDICTED_EXPIRY");

    // Default now parameter
    const live = evaluateAtRisk({ ...base, now: undefined });
    expect(live.shelfLifeLimitAt).not.toBeNull();
  });

  it("rankDiversionCandidates filters source order, grade mismatch, non-READY, zero remaining, and caps at 5", () => {
    const batch = new Date("2026-12-17T06:30:00Z");
    const now = new Date("2026-12-17T07:00:00Z");
    const candidates = [
      { orderId: "src", orderNo: "S", customerName: "C", siteName: "S", gradeId: "M25", siteStatus: "READY" as const, pourRateM3PerHr: 30, etaMin: 5, remainingQtyM3: 10 },
      { orderId: "wrong-grade", orderNo: "G", customerName: "C", siteName: "S", gradeId: "M30", siteStatus: "READY" as const, pourRateM3PerHr: 30, etaMin: 5, remainingQtyM3: 10 },
      { orderId: "on-hold", orderNo: "H", customerName: "C", siteName: "S", gradeId: "M25", siteStatus: "HOLD" as const, pourRateM3PerHr: 30, etaMin: 5, remainingQtyM3: 10 },
      { orderId: "zero-rem", orderNo: "Z", customerName: "C", siteName: "S", gradeId: "M25", siteStatus: "READY" as const, pourRateM3PerHr: 30, etaMin: 5, remainingQtyM3: 0 },
      ...Array.from({ length: 6 }, (_, i) => ({
        orderId: `ok-${i}`,
        orderNo: `OK-${i}`,
        customerName: "Cust",
        siteName: `Site ${i}`,
        gradeId: "M25",
        siteStatus: "READY" as const,
        pourRateM3PerHr: 30,
        etaMin: 25 - i * 3,
        remainingQtyM3: 14,
      })),
    ];

    const ranked = rankDiversionCandidates({
      sourceOrderId: "src",
      gradeId: "M25",
      loadQtyM3: 7,
      batchTime: batch,
      effectiveShelfLifeMin: 120,
      safetyMarginMin: 5,
      candidates,
      now,
    });
    expect(ranked).toHaveLength(5);
    expect(ranked[0].etaMin).toBeLessThanOrEqual(ranked[1].etaMin);

    // Default now parameter
    expect(
      rankDiversionCandidates({
        sourceOrderId: "src",
        gradeId: "M25",
        loadQtyM3: 7,
        batchTime: new Date(),
        effectiveShelfLifeMin: 120,
        safetyMarginMin: 5,
        candidates: [],
      })
    ).toEqual([]);
  });

  it("applyRetarderExtension rejects non-positive and >60 min cumulative extensions", () => {
    expect(
      applyRetarderExtension({
        currentShelfLifeMin: 120,
        currentAmberMin: 90,
        currentRedMin: 105,
        existingExtensionMin: 0,
        requestedExtensionMin: 0,
      }).ok
    ).toBe(false);

    expect(
      applyRetarderExtension({
        currentShelfLifeMin: 150,
        currentAmberMin: 120,
        currentRedMin: 135,
        existingExtensionMin: 45,
        requestedExtensionMin: 30,
      }).ok
    ).toBe(false);
  });

  it("calculateRejectionCost rounds decimals to 2 places", () => {
    expect(
      calculateRejectionCost({ rejectedQtyM3: 3.5, gradeMaterialCostPerM3: 4123.33, tripCostInr: 1250.5 })
    ).toEqual({
      materialCostInr: 14431.66,
      tripCostInr: 1250.5,
      totalCostInr: 15682.16,
    });
  });
});

describe("Full Branch & Edge Coverage — Stock", () => {
  it("evaluateStockShortage handles no shortage", () => {
    const res = evaluateStockShortage({
      currentStock: 100,
      todayRemainingReq: 10,
      tomorrowReq: 20,
      safetyBufferQty: 15,
    });
    expect(res).toEqual({ projectedBalance: 70, isShortage: false, shortfall: 0, shouldAlert: false });
  });

  it("evaluateStockCountLine handles systemQty = 0 (both zero and non-zero counted)", () => {
    expect(evaluateStockCountLine({ systemQty: 0, countedQty: 0, varianceAlertPct: 3 })).toEqual({
      varianceQty: 0,
      variancePct: 0,
      flagged: false,
    });
    expect(evaluateStockCountLine({ systemQty: 0, countedQty: 5, varianceAlertPct: 3 })).toEqual({
      varianceQty: 5,
      variancePct: 100,
      flagged: true,
    });
  });

  it("calculateDaysOfCover returns null for zero consumption and rounds positive cover", () => {
    expect(calculateDaysOfCover(100, 0)).toBeNull();
    expect(calculateDaysOfCover(100, -5)).toBeNull();
    expect(calculateDaysOfCover(140, 70)).toBe(14);
    expect(calculateDaysOfCover(-10, 70)).toBe(0);
  });
});

describe("Full Branch & Edge Coverage — RBAC", () => {
  it("checks global scope, plant scope filter, plant access, and every action", () => {
    const admin = { roles: ["ADMIN" as const], plantIds: [] };
    const md = { roles: ["MD" as const], plantIds: [] };
    const dispatcher = { roles: ["DISPATCHER" as const], plantIds: ["p1"] };
    const stores = { roles: ["PLANT_STORES" as const], plantIds: ["p1"] };
    const batcher = { roles: ["BATCHING_OPERATOR" as const], plantIds: ["p1"] };

    expect(hasRole(admin, "ADMIN")).toBe(true);
    expect(isGlobalScope(admin)).toBe(true);
    expect(isGlobalScope(md)).toBe(true);
    expect(isGlobalScope(dispatcher)).toBe(false);

    expect(canAccessPlant(admin, "any-plant")).toBe(true);
    expect(canAccessPlant(dispatcher, "p1")).toBe(true);
    expect(canAccessPlant(dispatcher, "p2")).toBe(false);

    expect(getPlantScopeFilter(admin)).toBeUndefined();
    expect(getPlantScopeFilter(dispatcher)).toEqual({ in: ["p1"] });

    expect(canPerform(stores, "VIEW_DISPATCH_BOARD")).toBe(false);
    expect(canPerform(stores, "RECORD_RECEIPT")).toBe(true);
    expect(canPerform(batcher, "VIEW_DISPATCH_BOARD")).toBe(true);
    expect(canPerform(batcher, "MARK_BATCHED")).toBe(true);

    const actions: Action[] = [
      "MANAGE_MASTER_DATA",
      "APPROVE_MIX_DESIGN",
      "MANAGE_ORDERS",
      "ASSIGN_RESOURCES",
      "SET_SITE_STATUS",
      "MARK_BATCHED",
      "OVERRIDE_BATCH",
      "RECORD_STAGE",
      "CAPTURE_EPOD",
      "DIVERT_LOAD",
      "APPROVE_RETARDER",
      "REJECT_LOAD",
      "RECORD_RECEIPT",
      "CREATE_STOCK_COUNT",
      "APPROVE_STOCK_COUNT",
      "VIEW_DISPATCH_BOARD",
      "VIEW_REPORTS",
      "VIEW_STOCK_REPORTS",
    ];
    for (const a of actions) {
      expect(typeof canPerform(admin, a)).toBe("boolean");
    }
  });
});

describe("Full Branch & Edge Coverage — i18n Messages & UI Labels", () => {
  it("renderNotificationText renders EN, TE, HI, falls back to EN, and handles unknown events & missing vars", () => {
    expect(CRITICAL_EVENTS).toContain("LOAD_AT_RISK");
    expect(MOBILE_UI_LABELS.TE.leftPlant).toBeTruthy();
    expect(MOBILE_UI_LABELS.HI.leftPlant).toBeTruthy();

    const en = renderNotificationText("LOAD_AMBER", "EN", { loadNo: "L1", site: "S1", age: 92 });
    expect(en.title).toContain("92");
    expect(en.body).toContain("L1");

    const te = renderNotificationText("SITE_READY", "TE", { site: "S1", orderNo: "O1", n: 1 });
    expect(te.body).toContain("S1");

    // Fallback to EN when TE lacks EPOD_CAPTURED
    const teFallback = renderNotificationText("EPOD_CAPTURED", "TE", { loadNo: "L1", qty: 7, site: "S1", receiver: "Arjun" });
    expect(teFallback.title).toBe("Delivery completed");

    // Unprovided placeholder kept intact
    const partial = renderNotificationText("LOAD_DIVERTED", "HI", { loadNo: "L1" });
    expect(partial.body).toContain("{newSite}");

    // Completely unknown event type
    const unknown = renderNotificationText("CUSTOM_EVENT_X", "EN", { foo: "bar" });
    expect(unknown.title).toBe("CUSTOM EVENT X");
    expect(unknown.body).toContain("bar");
  });

  it("formatRole, formatRoles, formatLoadStatus, formatSiteStatus, formatHoldReason cover known and fallback values", () => {
    expect(formatRole("BATCHING_OPERATOR")).toBe("Batching Operator");
    expect(formatRole("PLANT_STORES")).toBe("Stores Officer");
    expect(formatRole("CUSTOM_ROLE")).toBe("CUSTOM ROLE");
    expect(formatRoles(["DRIVER", "FIELD_OFFICER"])).toBe("Truck Driver · Field Officer");

    expect(formatLoadStatus("QUEUED")).toBe("Ready to Batch");
    expect(formatLoadStatus("IN_TRANSIT")).toBe("On the Way");
    expect(formatLoadStatus("UNKNOWN_STAT")).toBe("UNKNOWN STAT");

    expect(formatSiteStatus("UNKNOWN")).toBe("Waiting Check");
    expect(formatSiteStatus("READY")).toBe("Site Ready");
    expect(formatSiteStatus("HOLD")).toBe("Site On Hold");
    expect(formatSiteStatus("CUSTOM")).toBe("CUSTOM");

    expect(formatHoldReason(null)).toBe("");
    expect(formatHoldReason(undefined)).toBe("");
    expect(formatHoldReason("PUMP_NOT_READY")).toBe("Pump not ready");
    expect(formatHoldReason("OTHER")).toBe("Other reason");
    expect(formatHoldReason("SOME_NEW_REASON")).toBe("SOME NEW REASON");
  });

  it("SLA engine covers all 6 stages, settings validation, OK/L1/L2 escalation thresholds & fallbacks", () => {
    const base = new Date("2026-12-21T09:00:00Z");

    // getStageEnteredAt covers every status & missing timestamp fallback
    expect(getStageEnteredAt({ status: "BATCHED", batchTime: base })).toEqual(base);
    expect(getStageEnteredAt({ status: "BATCHED" })).toBeNull();
    expect(getStageEnteredAt({ status: "IN_TRANSIT", leftPlantAt: base })).toEqual(base);
    expect(getStageEnteredAt({ status: "IN_TRANSIT", batchTime: base })).toEqual(base);
    expect(getStageEnteredAt({ status: "IN_TRANSIT" })).toBeNull();
    expect(getStageEnteredAt({ status: "AT_SITE", reachedSiteAt: base })).toEqual(base);
    expect(getStageEnteredAt({ status: "AT_SITE" })).toBeNull();
    expect(getStageEnteredAt({ status: "POURING", pourStartedAt: base })).toEqual(base);
    expect(getStageEnteredAt({ status: "POURING" })).toBeNull();
    expect(getStageEnteredAt({ status: "POURED", pourEndedAt: base })).toEqual(base);
    expect(getStageEnteredAt({ status: "POURED" })).toBeNull();
    expect(getStageEnteredAt({ status: "DELIVERED", deliveredAt: base })).toEqual(base);
    expect(getStageEnteredAt({ status: "DELIVERED" })).toBeNull();
    expect(getStageEnteredAt({ status: "PLANNED", batchTime: base })).toBeNull();

    // normalizeAndValidateStageSlas
    const def = normalizeAndValidateStageSlas({});
    expect(def.ok).toBe(true);
    if (def.ok) {
      expect(def.stageSlas).toEqual(DEFAULT_STAGE_SLAS);
      expect(def.stageSlaL2GraceMin).toBe(DEFAULT_STAGE_SLA_L2_GRACE_MIN);
    }

    const valid = normalizeAndValidateStageSlas({
      stageSlas: { BATCHED: 10, IN_TRANSIT: 30 },
      stageSlaL2GraceMin: 12,
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.stageSlas.BATCHED).toBe(10);
      expect(valid.stageSlas.IN_TRANSIT).toBe(30);
      expect(valid.stageSlaL2GraceMin).toBe(12);
    }

    expect(normalizeAndValidateStageSlas({ stageSlas: { BATCHED: 0 } }).ok).toBe(false);
    expect(normalizeAndValidateStageSlas({ stageSlas: { IN_TRANSIT: 481 } }).ok).toBe(false);
    expect(normalizeAndValidateStageSlas({ stageSlaL2GraceMin: 0 }).ok).toBe(false);
    expect(normalizeAndValidateStageSlas({ stageSlaL2GraceMin: 241 }).ok).toBe(false);

    // parseCompanySettings merges valid stageSlas and ignores invalid values
    const parsed = parseCompanySettings({ stageSlas: { BATCHED: 12, AT_SITE: -5 } });
    expect(parsed.stageSlas.BATCHED).toBe(12);
    expect(parsed.stageSlas.AT_SITE).toBe(DEFAULT_STAGE_SLAS.AT_SITE);

    // evaluateStageSla returns null for non-SLA stage or missing timestamp
    expect(
      evaluateStageSla({
        load: { status: "PLANNED" },
        stageSlas: DEFAULT_STAGE_SLAS,
        stageSlaL2GraceMin: 15,
        now: base,
      })
    ).toBeNull();
    expect(
      evaluateStageSla({
        load: { status: "AT_SITE", reachedSiteAt: null },
        stageSlas: DEFAULT_STAGE_SLAS,
        stageSlaL2GraceMin: 15,
        now: base,
      })
    ).toBeNull();

    // OK (< slaMin), LEVEL_1 (>= slaMin, < slaMin + grace), LEVEL_2 (>= slaMin + grace)
    const okRes = evaluateStageSla({
      load: { status: "BATCHED", batchTime: base },
      stageSlas: DEFAULT_STAGE_SLAS,
      stageSlaL2GraceMin: 15,
      now: new Date(base.getTime() + 10 * 60000),
    });
    expect(okRes?.level).toBe("OK");
    expect(okRes?.overdueMin).toBe(0);

    const l1Res = evaluateStageSla({
      load: { status: "BATCHED", batchTime: base },
      stageSlas: DEFAULT_STAGE_SLAS,
      stageSlaL2GraceMin: 15,
      now: new Date(base.getTime() + 20 * 60000),
    });
    expect(l1Res?.level).toBe("LEVEL_1");
    expect(l1Res?.overdueMin).toBe(5);

    const l2Res = evaluateStageSla({
      load: { status: "BATCHED", batchTime: base },
      stageSlas: DEFAULT_STAGE_SLAS,
      stageSlaL2GraceMin: 15,
      now: new Date(base.getTime() + 30 * 60000),
    });
    expect(l2Res?.level).toBe("LEVEL_2");
    expect(l2Res?.overdueMin).toBe(15);

    // Default `now` parameter branch
    const nowRes = evaluateStageSla({
      load: { status: "BATCHED", batchTime: new Date(Date.now() - 5 * 60000) },
      stageSlas: DEFAULT_STAGE_SLAS,
      stageSlaL2GraceMin: 15,
    });
    expect(nowRes?.level).toBe("OK");

    // New multilingual notification templates render cleanly
    const l1Te = renderNotificationText("STAGE_SLA_ESCALATION_L1", "TE", {
      loadNo: "L1",
      truck: "TS09",
      site: "S1",
      stageLabel: "Batched → Leave Plant",
      elapsedMin: 20,
      slaMin: 15,
    });
    expect(l1Te.title).toContain("L1");
    const l2Hi = renderNotificationText("STAGE_SLA_ESCALATION_L2", "HI", {
      loadNo: "L1",
      truck: "TS09",
      site: "S1",
      stageLabel: "Batched → Leave Plant",
      elapsedMin: 35,
      slaMin: 15,
      overdueMin: 20,
    });
    expect(l2Hi.title).toContain("MD");
  });
});
