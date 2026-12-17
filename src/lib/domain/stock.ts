export interface StockShortageEvalInput {
  currentStock: number;
  todayRemainingReq: number;
  tomorrowReq: number;
  safetyBufferQty: number;
  lastAlertedShortfall?: number | null;
}

export interface StockShortageEvalResult {
  projectedBalance: number;
  isShortage: boolean;
  shortfall: number;
  shouldAlert: boolean;
}

/**
 * FR-STK-07 & AC-24:
 * Shortage if currentStock - todayRemainingReq - tomorrowReq < safetyBufferQty.
 * Alert once per material/plant/day; repeat only if shortfall grows by > 10%.
 */
export function evaluateStockShortage(
  input: StockShortageEvalInput
): StockShortageEvalResult {
  const projectedBalance =
    Math.round((input.currentStock - input.todayRemainingReq - input.tomorrowReq) * 1000) / 1000;
  const isShortage = projectedBalance < input.safetyBufferQty;
  const shortfall = isShortage
    ? Math.round((input.safetyBufferQty - projectedBalance) * 1000) / 1000
    : 0;

  let shouldAlert = false;
  if (isShortage) {
    if (input.lastAlertedShortfall == null) {
      shouldAlert = true;
    } else if (shortfall > input.lastAlertedShortfall * 1.1) {
      shouldAlert = true;
    }
  }

  return { projectedBalance, isShortage, shortfall, shouldAlert };
}

/**
 * FR-STK-08 & AC-25:
 * Variance = counted - system; variancePct = |variance / system| * 100.
 * Flagged if variancePct > alertPct (default 3%).
 */
export function evaluateStockCountLine(params: {
  systemQty: number;
  countedQty: number;
  varianceAlertPct: number;
}): { varianceQty: number; variancePct: number; flagged: boolean } {
  const varianceQty = Math.round((params.countedQty - params.systemQty) * 1000) / 1000;
  const variancePct =
    params.systemQty === 0
      ? varianceQty === 0
        ? 0
        : 100
      : Math.round((Math.abs(varianceQty) / Math.abs(params.systemQty)) * 10000) / 100;
  const flagged = variancePct > params.varianceAlertPct;
  return { varianceQty, variancePct, flagged };
}

/**
 * FR-STK-09: Days of cover = stock / avg daily consumption over last 7 days.
 */
export function calculateDaysOfCover(currentStock: number, last7DaysConsumption: number): number | null {
  const avgDaily = last7DaysConsumption / 7;
  if (avgDaily <= 0) return null;
  return Math.round((Math.max(0, currentStock) / avgDaily) * 10) / 10;
}
