import { describe, it, expect } from "vitest";
import {
  DEFAULT_COMPANY_SETTINGS,
  normalizeAndValidateShelfLife,
  resolveEffectiveShelfLife,
  SHELF_LIFE_VALIDATION_ERROR,
} from "@/lib/domain/settings";
import {
  calculateFeasibility,
  generateLoadPlan,
  calculateRecommendedBatchTime,
  replanQuantitiesForTruckCapacity,
} from "@/lib/domain/planning";
import {
  computeConcreteAge,
  validateSiteReadyChecks,
  assertLoadTransition,
} from "@/lib/domain/lifecycles";
import {
  evaluateAtRisk,
  rankDiversionCandidates,
  applyRetarderExtension,
  calculateRejectionCost,
} from "@/lib/domain/shelf-life";
import {
  detectGeofenceTransition,
  mergeStageTimestamp,
  normalizeEventTimestamp,
  calculateWaitingTime,
} from "@/lib/domain/geofence";
import { evaluateStockShortage, evaluateStockCountLine } from "@/lib/domain/stock";
import { canPerform } from "@/lib/auth/rbac";

describe("RMC Cloud Phase 1 Acceptance Criteria (AC-01 to AC-30)", () => {
  it("AC-01 & AC-02: Feasibility check (Rule 7.1)", () => {
    const warn = calculateFeasibility({
      defaultTruckCapacityM3: 7,
      pourRateM3PerHr: 30,
      travelTimeMin: 95,
      batchToDepartureMin: 7,
      siteSetupAllowanceMin: 5,
      shelfLifeMin: 120,
    });
    expect(warn.neededMin).toBe(121);
    expect(warn.status).toBe("WARNING");

    const ok = calculateFeasibility({
      defaultTruckCapacityM3: 7,
      pourRateM3PerHr: 30,
      travelTimeMin: 60,
      batchToDepartureMin: 7,
      siteSetupAllowanceMin: 5,
      shelfLifeMin: 120,
    });
    expect(ok.neededMin).toBe(86);
    expect(ok.status).toBe("FEASIBLE");
  });

  it("AC-03: Load plan rule (Rule 7.2) - 60m3 at 21m3/h, start 07:00, travel 20m", () => {
    const pourStart = new Date("2026-12-17T07:00:00Z");
    const plan = generateLoadPlan({
      orderedQtyM3: 60,
      defaultTruckCapacityM3: 7,
      pourStartAt: pourStart,
      pourRateM3PerHr: 21,
      travelTimeMin: 20,
      batchToDepartureMin: 7,
    });
    expect(plan).toHaveLength(9);
    expect(plan.slice(0, 8).every((l) => l.plannedQtyM3 === 7)).toBe(true);
    expect(plan[8].plannedQtyM3).toBe(4);
    expect(plan[0].plannedBatchAt.toISOString()).toBe("2026-12-17T06:33:00.000Z");
    expect(plan[1].plannedBatchAt.toISOString()).toBe("2026-12-17T06:53:00.000Z");
  });

  it("FR-SCH-08: Re-plan remaining quantities when assigned truck capacity differs", () => {
    const replanned = replanQuantitiesForTruckCapacity({
      targetLoadIndex: 0,
      unbatchedQuantities: [7, 7, 4],
      assignedTruckCapacityM3: 6,
      defaultTruckCapacityM3: 7,
    });
    expect(replanned).toEqual([6, 7, 5]);
  });

  it("Rule 8.1: Recommended batch time paces Load 2+ behind slower previous pour", () => {
    const planned = new Date("2026-12-17T06:53:00Z");
    const prevEnd = new Date("2026-12-17T08:00:00Z");
    const rec = calculateRecommendedBatchTime({
      sequenceNo: 2,
      plannedBatchAt: planned,
      previousLoadPredictedPourEnd: prevEnd,
      loadQtyM3: 7,
      pourRateM3PerHr: 21,
      travelTimeMin: 20,
      batchToDepartureMin: 7,
    });
    expect(rec.toISOString()).toBe("2026-12-17T07:13:00.000Z");
  });

  it("AC-05: Site ready refuses without all three checks", () => {
    expect(validateSiteReadyChecks({ pumpReady: true, accessClear: true, labourPresent: false }).ok).toBe(false);
    expect(validateSiteReadyChecks({ pumpReady: true, accessClear: true, labourPresent: true }).ok).toBe(true);
  });

  it("AC-11, AC-12 & FR-TRP-04: Geofence transitions & earliest timestamp merge", () => {
    // Leaves plant
    expect(
      detectGeofenceTransition({
        status: "BATCHED",
        lat: 17.52,
        lng: 78.47,
        plantLat: 17.537,
        plantLng: 78.484,
        plantRadiusM: 150,
        siteLat: 17.484,
        siteLng: 78.399,
        siteRadiusM: 100,
        leftPlantAt: null,
        reachedSiteAt: null,
        leftSiteAt: null,
        returnedAt: null,
      })
    ).toBe("LEFT_PLANT");

    // Site arrival ignored if leftPlantAt is null (nearby site edge case)
    expect(
      detectGeofenceTransition({
        status: "IN_TRANSIT",
        lat: 17.484,
        lng: 78.399,
        plantLat: 17.537,
        plantLng: 78.484,
        plantRadiusM: 150,
        siteLat: 17.484,
        siteLng: 78.399,
        siteRadiusM: 100,
        leftPlantAt: null,
        reachedSiteAt: null,
        leftSiteAt: null,
        returnedAt: null,
      })
    ).toBeNull();

    // AC-12: Earliest time kept
    const autoTime = new Date("2026-12-17T07:10:00Z");
    const manualTime = new Date("2026-12-17T07:12:00Z");
    expect(mergeStageTimestamp(autoTime, manualTime).toISOString()).toBe(autoTime.toISOString());

    // Section 17: Clock skew > 10 min
    const serverNow = new Date("2026-12-17T08:00:00Z");
    const skewed = new Date("2026-12-17T07:40:00Z");
    const norm = normalizeEventTimestamp(skewed, serverNow);
    expect(norm.clockSkewFlag).toBe(true);
    expect(norm.effectiveTime.toISOString()).toBe(serverNow.toISOString());
  });

  it("AC-13: Waiting time & billable waiting time", () => {
    const res = calculateWaitingTime({
      reachedSiteAt: new Date("2026-12-17T07:10:00Z"),
      pourStartedAt: new Date("2026-12-17T07:32:00Z"),
      freeWaitingTimeMin: 15,
    });
    expect(res).toEqual({ waitingMin: 22, billableWaitingMin: 7 });
  });

  it("AC-15 & AC-16: Concrete age state transitions (defaults & plant override)", () => {
    const batch = new Date("2026-12-17T06:30:00Z");
    expect(
      computeConcreteAge({
        batchTime: batch,
        effectiveAmberMin: 90,
        effectiveRedMin: 105,
        effectiveShelfLifeMin: 120,
        now: new Date("2026-12-17T08:00:00Z"),
      }).ageState
    ).toBe("AMBER");
    expect(
      computeConcreteAge({
        batchTime: batch,
        effectiveAmberMin: 90,
        effectiveRedMin: 105,
        effectiveShelfLifeMin: 120,
        now: new Date("2026-12-17T08:15:00Z"),
      }).ageState
    ).toBe("RED");
    expect(
      computeConcreteAge({
        batchTime: batch,
        effectiveAmberMin: 90,
        effectiveRedMin: 105,
        effectiveShelfLifeMin: 120,
        now: new Date("2026-12-17T08:30:00Z"),
      }).ageState
    ).toBe("EXPIRED");

    // AC-16: Plant override 45 / 30 / 40
    const resolved = resolveEffectiveShelfLife(
      DEFAULT_COMPANY_SETTINGS,
      { shelfLifeMin: 45, amberThresholdMin: 30, redThresholdMin: 40 },
      null
    );
    expect(resolved).toEqual({ shelfLifeMin: 45, amberMin: 30, redMin: 40, source: "PLANT" });
  });

  it("AC-18 & FR-CFG-04: Shelf life validation and 75%/87.5% defaults", () => {
    const invalid = normalizeAndValidateShelfLife({ shelfLifeMin: 120, amberMin: 100, redMin: 95 });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error).toBe(SHELF_LIFE_VALIDATION_ERROR);

    const defaulted = normalizeAndValidateShelfLife({ shelfLifeMin: 120 });
    expect(defaulted).toEqual({ ok: true, shelfLifeMin: 120, amberMin: 90, redMin: 105 });
  });

  it("AC-19: At-risk prediction (Rule 10.1)", () => {
    const res = evaluateAtRisk({
      status: "IN_TRANSIT",
      siteStatus: "READY",
      batchTime: new Date("2026-12-17T06:30:00Z"),
      effectiveShelfLifeMin: 120,
      safetyMarginMin: 5,
      batchToDepartureMin: 7,
      travelTimeMin: 20,
      liveEtaMin: 45,
      loadQtyM3: 7,
      pourRateM3PerHr: 30,
      now: new Date("2026-12-17T07:30:00Z"), // ETA arrival 08:15, unloading 14m -> 08:29 > 08:25
    });
    expect(res.isAtRisk).toBe(true);
    expect(res.predictedPourEndAt?.toISOString()).toBe("2026-12-17T08:29:00.000Z");
  });

  it("AC-20: Diversion candidate ranking (Rule 10.2)", () => {
    const ranked = rankDiversionCandidates({
      sourceOrderId: "ord-1",
      gradeId: "M25",
      loadQtyM3: 7,
      batchTime: new Date("2026-12-17T06:30:00Z"),
      effectiveShelfLifeMin: 120,
      safetyMarginMin: 5,
      now: new Date("2026-12-17T07:45:00Z"), // limit 08:25 (40m left)
      candidates: [
        {
          orderId: "ord-2",
          orderNo: "HYD1-002",
          customerName: "MyHome",
          siteName: "S2",
          gradeId: "M25",
          siteStatus: "READY",
          pourRateM3PerHr: 28, // 15m unload
          etaMin: 20, // 20 + 15 = 35 <= 40 -> feasible
          remainingQtyM3: 28,
        },
        {
          orderId: "ord-3",
          orderNo: "HYD1-003",
          customerName: "Aparna",
          siteName: "S3",
          gradeId: "M25",
          siteStatus: "READY",
          pourRateM3PerHr: 28,
          etaMin: 35, // 35 + 15 = 50 > 40 -> infeasible
          remainingQtyM3: 14,
        },
      ],
    });
    expect(ranked).toHaveLength(1);
    expect(ranked[0].orderId).toBe("ord-2");
    expect(ranked[0].etaMin).toBe(20);
  });

  it("AC-22: Retarder extension moves shelf life & thresholds", () => {
    const ext = applyRetarderExtension({
      currentShelfLifeMin: 120,
      currentAmberMin: 90,
      currentRedMin: 105,
      existingExtensionMin: 0,
      requestedExtensionMin: 30,
    });
    expect(ext).toEqual({
      ok: true,
      newShelfLifeMin: 150,
      newAmberMin: 120,
      newRedMin: 135,
      totalExtensionMin: 30,
    });
  });

  it("AC-23: Rejection cost calculation (Rule 10.3)", () => {
    const cost = calculateRejectionCost({
      rejectedQtyM3: 7,
      gradeMaterialCostPerM3: 4000,
      tripCostInr: 1500,
    });
    expect(cost).toEqual({ materialCostInr: 28000, tripCostInr: 1500, totalCostInr: 29500 });
  });

  it("AC-24: Stock shortage & >10% shortfall growth dedup", () => {
    // 20 - 4 - 18 = -2 < 5 -> shortfall = 7
    const first = evaluateStockShortage({
      currentStock: 20,
      todayRemainingReq: 4,
      tomorrowReq: 18,
      safetyBufferQty: 5,
      lastAlertedShortfall: null,
    });
    expect(first.isShortage).toBe(true);
    expect(first.shortfall).toBe(7);
    expect(first.shouldAlert).toBe(true);

    // Same shortfall -> no repeat
    const repeat = evaluateStockShortage({
      currentStock: 20,
      todayRemainingReq: 4,
      tomorrowReq: 18,
      safetyBufferQty: 5,
      lastAlertedShortfall: 7,
    });
    expect(repeat.shouldAlert).toBe(false);

    // Shortfall grows > 10% (7 -> 8) -> alert again
    const grown = evaluateStockShortage({
      currentStock: 19,
      todayRemainingReq: 4,
      tomorrowReq: 18,
      safetyBufferQty: 5,
      lastAlertedShortfall: 7,
    });
    expect(grown.shouldAlert).toBe(true);
  });

  it("AC-25: Stock count variance > 3% flagged", () => {
    const line = evaluateStockCountLine({ systemQty: 50, countedQty: 47, varianceAlertPct: 3 });
    expect(line).toEqual({ varianceQty: -3, variancePct: 6, flagged: true });
  });

  it("AC-30 & FR-LIF-01: RBAC blocks Driver from dispatch/divert & state machine blocks invalid transitions", () => {
    expect(canPerform({ roles: ["DRIVER"] }, "VIEW_DISPATCH_BOARD")).toBe(false);
    expect(canPerform({ roles: ["DRIVER"] }, "DIVERT_LOAD")).toBe(false);
    expect(canPerform({ roles: ["DISPATCHER"] }, "DIVERT_LOAD")).toBe(true);
    expect(canPerform({ roles: ["QC"] }, "APPROVE_RETARDER")).toBe(true);
    expect(() => assertLoadTransition("PLANNED", "DELIVERED")).toThrow();
  });
});
