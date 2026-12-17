export interface FeasibilityInput {
  defaultTruckCapacityM3: number;
  pourRateM3PerHr: number;
  travelTimeMin: number;
  batchToDepartureMin: number;
  siteSetupAllowanceMin: number;
  shelfLifeMin: number;
}

export interface FeasibilityResult {
  unloadingMin: number;
  neededMin: number;
  shelfLifeMin: number;
  status: "FEASIBLE" | "WARNING";
  marginMin: number;
}

/**
 * Rule 7.1:
 * Unloading time = default truck capacity / pour rate * 60
 * Time needed = batch-to-departure + travel + site setup + unloading
 * Feasible if time needed <= shelf life
 */
export function calculateFeasibility(input: FeasibilityInput): FeasibilityResult {
  const unloadingMin = (input.defaultTruckCapacityM3 / input.pourRateM3PerHr) * 60;
  const neededMin =
    input.batchToDepartureMin +
    input.travelTimeMin +
    input.siteSetupAllowanceMin +
    unloadingMin;

  const roundedNeeded = Math.round(neededMin * 10) / 10;
  const status = roundedNeeded <= input.shelfLifeMin ? "FEASIBLE" : "WARNING";

  return {
    unloadingMin: Math.round(unloadingMin * 10) / 10,
    neededMin: roundedNeeded,
    shelfLifeMin: input.shelfLifeMin,
    status,
    marginMin: Math.round((input.shelfLifeMin - roundedNeeded) * 10) / 10,
  };
}

export interface PlannedLoadSpec {
  sequenceNo: number;
  plannedQtyM3: number;
  plannedArrivalAt: Date;
  plannedBatchAt: Date;
}

export interface LoadPlanInput {
  orderedQtyM3: number;
  defaultTruckCapacityM3: number;
  pourStartAt: Date;
  pourRateM3PerHr: number;
  travelTimeMin: number;
  batchToDepartureMin: number;
  startSequenceNo?: number;
}

/**
 * Rule 7.2:
 * Number of loads = ceil(orderedQty / truckCapacity)
 * Interval = truckCapacity / pourRate * 60
 * Planned arrival(k) = pourStart + (k - 1) * interval
 * Planned batch(k) = plannedArrival(k) - travelTime - batchToDeparture
 */
export function generateLoadPlan(input: LoadPlanInput): PlannedLoadSpec[] {
  const {
    orderedQtyM3,
    defaultTruckCapacityM3,
    pourStartAt,
    pourRateM3PerHr,
    travelTimeMin,
    batchToDepartureMin,
    startSequenceNo = 1,
  } = input;

  if (
    !Number.isFinite(orderedQtyM3) ||
    orderedQtyM3 <= 0 ||
    !Number.isFinite(defaultTruckCapacityM3) ||
    defaultTruckCapacityM3 <= 0 ||
    !Number.isFinite(pourRateM3PerHr) ||
    pourRateM3PerHr <= 0
  ) {
    return [];
  }

  const numLoads = Math.ceil(orderedQtyM3 / defaultTruckCapacityM3);
  const intervalMin = (defaultTruckCapacityM3 / pourRateM3PerHr) * 60;
  const leadMin = travelTimeMin + batchToDepartureMin;

  const loads: PlannedLoadSpec[] = [];
  let remaining = Math.round(orderedQtyM3 * 100) / 100;

  for (let i = 0; i < numLoads; i++) {
    const qty = Math.min(defaultTruckCapacityM3, remaining);
    remaining = Math.max(0, Math.round((remaining - qty) * 100) / 100);

    const plannedArrivalAt = new Date(pourStartAt.getTime() + i * intervalMin * 60000);
    const plannedBatchAt = new Date(plannedArrivalAt.getTime() - leadMin * 60000);

    loads.push({
      sequenceNo: startSequenceNo + i,
      plannedQtyM3: Math.round(qty * 100) / 100,
      plannedArrivalAt,
      plannedBatchAt,
    });
  }

  return loads;
}

/**
 * Rule 8.1: Recommended batch time
 * Load 1: plannedBatchAt
 * Load 2+: max(plannedBatchAt, prevLoad.predictedPourEnd - unloadingMin - travelTimeMin - batchToDepartureMin)
 */
export function calculateRecommendedBatchTime(params: {
  sequenceNo: number;
  plannedBatchAt: Date;
  previousLoadPredictedPourEnd?: Date | null;
  loadQtyM3: number;
  pourRateM3PerHr: number;
  travelTimeMin: number;
  batchToDepartureMin: number;
}): Date {
  if (params.sequenceNo <= 1 || !params.previousLoadPredictedPourEnd) {
    return params.plannedBatchAt;
  }

  const unloadingMin = (params.loadQtyM3 / params.pourRateM3PerHr) * 60;
  const shiftMs =
    (unloadingMin + params.travelTimeMin + params.batchToDepartureMin) * 60000;
  const pacedBatchAt = new Date(params.previousLoadPredictedPourEnd.getTime() - shiftMs);

  return pacedBatchAt.getTime() > params.plannedBatchAt.getTime()
    ? pacedBatchAt
    : params.plannedBatchAt;
}

/**
 * FR-SCH-08: When assigned truck capacity differs from planned qty, adjust this load
 * and re-plan remaining unbatched quantities.
 */
export function replanQuantitiesForTruckCapacity(params: {
  targetLoadIndex: number;
  unbatchedQuantities: number[];
  assignedTruckCapacityM3: number;
  defaultTruckCapacityM3: number;
}): number[] {
  const { targetLoadIndex, unbatchedQuantities, assignedTruckCapacityM3, defaultTruckCapacityM3 } =
    params;
  if (targetLoadIndex < 0 || targetLoadIndex >= unbatchedQuantities.length) {
    return unbatchedQuantities;
  }

  const before = unbatchedQuantities.slice(0, targetLoadIndex);
  const remainingTotal =
    Math.round(
      unbatchedQuantities
        .slice(targetLoadIndex)
        .reduce((sum, q) => sum + q, 0) * 100
    ) / 100;

  const targetQty = Math.min(assignedTruckCapacityM3, remainingTotal);
  let rest = Math.max(0, Math.round((remainingTotal - targetQty) * 100) / 100);
  const after: number[] = [];

  while (rest > 0.001) {
    const q = Math.min(defaultTruckCapacityM3, rest);
    after.push(Math.round(q * 100) / 100);
    rest = Math.max(0, Math.round((rest - q) * 100) / 100);
  }

  return [...before, Math.round(targetQty * 100) / 100, ...after];
}
