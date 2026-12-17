import type { LoadStatus } from "@prisma/client";

const EARTH_RADIUS_M = 6371000;

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Estimate driving ETA in minutes using Haversine distance * road factor (1.35) / avg urban truck speed (25 km/h).
 */
export function estimateTravelMinutes(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
  avgSpeedKmh = 25
): number {
  const distKm = (haversineDistanceMeters(lat1, lng1, lat2, lng2) / 1000) * 1.35;
  return Math.max(1, Math.round((distKm / avgSpeedKmh) * 60));
}

export type GeofenceTransition = "LEFT_PLANT" | "REACHED_SITE" | "LEFT_SITE" | "BACK_AT_PLANT" | null;

/**
 * FR-TRP-02 & FR-TRP-04:
 * - BATCHED + outside plant geofence -> LEFT_PLANT
 * - IN_TRANSIT + inside load's own site geofence (only if leftPlantAt exists) -> REACHED_SITE
 * - DELIVERED or REJECTED + outside site geofence (and leftSiteAt not set yet) -> LEFT_SITE
 * - DELIVERED or REJECTED + leftSiteAt set + inside plant geofence -> BACK_AT_PLANT
 */
export function detectGeofenceTransition(params: {
  status: LoadStatus;
  lat: number;
  lng: number;
  plantLat: number;
  plantLng: number;
  plantRadiusM: number;
  siteLat: number;
  siteLng: number;
  siteRadiusM: number;
  leftPlantAt: Date | null;
  reachedSiteAt: Date | null;
  leftSiteAt: Date | null;
  returnedAt: Date | null;
}): GeofenceTransition {
  const distPlant = haversineDistanceMeters(params.lat, params.lng, params.plantLat, params.plantLng);
  const distSite = haversineDistanceMeters(params.lat, params.lng, params.siteLat, params.siteLng);

  const inPlant = distPlant <= params.plantRadiusM;
  const inSite = distSite <= params.siteRadiusM;

  if (params.status === "BATCHED" && !inPlant) {
    return "LEFT_PLANT";
  }

  // FR-TRP-04: Arrival at site ignored if load has not left plant
  if (params.status === "IN_TRANSIT" && params.leftPlantAt && inSite) {
    return "REACHED_SITE";
  }

  if ((params.status === "DELIVERED" || params.status === "REJECTED") && !params.returnedAt) {
    if (!params.leftSiteAt && !inSite) {
      return "LEFT_SITE";
    }
    // FR-TRP-04: Return to plant ignored if load has not left site
    if (params.leftSiteAt && inPlant) {
      return "BACK_AT_PLANT";
    }
  }

  return null;
}

/**
 * FR-TRP-03: If both manual and automatic timestamps exist, keep the earlier one.
 */
export function mergeStageTimestamp(existing: Date | null | undefined, incoming: Date): Date {
  if (!existing) return incoming;
  return existing.getTime() <= incoming.getTime() ? existing : incoming;
}

/**
 * Section 17: Phone clock wrong by > 10 minutes -> use server time and flag device.
 */
export function normalizeEventTimestamp(
  clientOccurredAt: Date | null | undefined,
  serverNow = new Date()
): { effectiveTime: Date; clockSkewFlag: boolean } {
  if (!clientOccurredAt || Number.isNaN(clientOccurredAt.getTime())) {
    return { effectiveTime: serverNow, clockSkewFlag: false };
  }
  const diffMs = Math.abs(serverNow.getTime() - clientOccurredAt.getTime());
  if (diffMs > 10 * 60 * 1000) {
    return { effectiveTime: serverNow, clockSkewFlag: true };
  }
  return { effectiveTime: clientOccurredAt, clockSkewFlag: false };
}

/**
 * FR-TRP-08: Waiting time = pourStarted - reachedSite; billable = max(0, waiting - freeWaitingTime)
 */
export function calculateWaitingTime(params: {
  reachedSiteAt: Date | null;
  pourStartedAt: Date | null;
  freeWaitingTimeMin: number;
}): { waitingMin: number; billableWaitingMin: number } {
  if (!params.reachedSiteAt || !params.pourStartedAt) {
    return { waitingMin: 0, billableWaitingMin: 0 };
  }
  const waitingMin = Math.max(
    0,
    Math.round((params.pourStartedAt.getTime() - params.reachedSiteAt.getTime()) / 60000)
  );
  const billableWaitingMin = Math.max(0, waitingMin - params.freeWaitingTimeMin);
  return { waitingMin, billableWaitingMin };
}
