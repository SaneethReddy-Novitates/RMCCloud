import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { canAccessPlant, hasRole } from "@/lib/auth/rbac";
import { detectGeofenceTransition, estimateTravelMinutes, mergeStageTimestamp } from "@/lib/domain/geofence";
import { parseCompanySettings } from "@/lib/domain/settings";
import { dispatchEventNotifications } from "@/lib/notifications/service";
import { reconcileCompanyState } from "@/lib/domain/reconciler";

export async function POST(req: NextRequest) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { user } = auth;

  const body = await req.json().catch(() => null);
  const loadId = String(body?.loadId ?? "");
  const lat = Number(body?.lat);
  const lng = Number(body?.lng);
  if (!loadId || Number.isNaN(lat) || Number.isNaN(lng)) {
    return jsonError("loadId, lat, and lng are required.");
  }

  const load = await prisma.load.findFirst({
    where: { id: loadId, companyId: user.companyId },
    include: {
      order: { include: { plant: true, site: true, siteTokens: true } },
      truckVehicle: true,
    },
  });
  if (!load) return jsonError("Load not found", 404);
  if (!canAccessPlant(user, load.order.plantId)) {
    return jsonError("Forbidden for this plant", 403);
  }
  const isSupervisor = hasRole(user, "DISPATCHER", "PLANT_MANAGER", "ADMIN");
  if (!isSupervisor && load.driverId !== user.id) {
    return jsonError("Only the assigned driver or dispatch supervisor can update truck location.", 403);
  }

  const company = await prisma.company.findUnique({ where: { id: user.companyId } });
  const settings = parseCompanySettings(company?.settings);
  const now = new Date();

  const etaMin =
    load.status === "IN_TRANSIT" || load.status === "BATCHED"
      ? estimateTravelMinutes(lat, lng, load.order.site.lat, load.order.site.lng)
      : 0;

  if (load.truckVehicleId) {
    await prisma.truckLocation.create({
      data: {
        companyId: user.companyId,
        vehicleId: load.truckVehicleId,
        driverId: load.driverId ?? user.id,
        loadId: load.id,
        recordedAt: now,
        lat,
        lng,
        speedKmh: body?.speedKmh != null ? Number(body.speedKmh) : null,
        accuracyM: body?.accuracyM != null ? Number(body.accuracyM) : null,
      },
    });
  }

  const transition = detectGeofenceTransition({
    status: load.status,
    lat,
    lng,
    plantLat: load.order.plant.lat,
    plantLng: load.order.plant.lng,
    plantRadiusM: load.order.plant.geofenceRadiusM ?? settings.plantGeofenceRadiusM,
    siteLat: load.order.site.lat,
    siteLng: load.order.site.lng,
    siteRadiusM: load.order.site.geofenceRadiusM ?? settings.siteGeofenceRadiusM,
    leftPlantAt: load.leftPlantAt,
    reachedSiteAt: load.reachedSiteAt,
    leftSiteAt: load.leftSiteAt,
    returnedAt: load.returnedAt,
  });

  const updateData: Record<string, unknown> = {
    lastLat: lat,
    lastLng: lng,
    lastLocationAt: now,
    liveEtaMin: etaMin,
    locationUnavailable: false,
  };

  if (transition === "LEFT_PLANT") {
    updateData.status = "IN_TRANSIT";
    updateData.leftPlantAt = mergeStageTimestamp(load.leftPlantAt, now);
  } else if (transition === "REACHED_SITE") {
    updateData.status = "AT_SITE";
    updateData.reachedSiteAt = mergeStageTimestamp(load.reachedSiteAt, now);
    updateData.liveEtaMin = 0;
  } else if (transition === "LEFT_SITE") {
    updateData.leftSiteAt = mergeStageTimestamp(load.leftSiteAt, now);
  } else if (transition === "BACK_AT_PLANT") {
    updateData.returnedAt = mergeStageTimestamp(load.returnedAt, now);
    if (load.status === "DELIVERED") {
      updateData.status = "RETURNED";
    }
  }

  await prisma.load.update({ where: { id: load.id }, data: updateData });

  if (transition) {
    await prisma.loadEvent.create({
      data: {
        companyId: user.companyId,
        loadId: load.id,
        eventType: transition,
        occurredAt: now,
        source: "AUTOMATIC",
        lat,
        lng,
      },
    });

    if (transition === "LEFT_PLANT") {
      const trackTok = load.order.siteTokens.find((t) => t.purpose === "TRACK_TRUCK");
      const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
      await dispatchEventNotifications({
        companyId: user.companyId,
        plantId: load.order.plantId,
        eventType: "LEFT_PLANT",
        orderId: load.orderId,
        loadId: load.id,
        fieldOfficerId: load.order.fieldOfficerId,
        siteId: load.order.siteId,
        vars: {
          truck: load.truckVehicle?.registration ?? "TM",
          site: load.order.site.name,
          eta: `${etaMin} min`,
          link: trackTok ? `${appUrl}/c/track/${trackTok.token}` : appUrl,
        },
      });
    } else if (transition === "REACHED_SITE") {
      await dispatchEventNotifications({
        companyId: user.companyId,
        plantId: load.order.plantId,
        eventType: "REACHED_SITE",
        orderId: load.orderId,
        loadId: load.id,
        fieldOfficerId: load.order.fieldOfficerId,
        vars: {
          truck: load.truckVehicle?.registration ?? "TM",
          site: load.order.site.name,
          age: load.batchTime ? Math.floor((now.getTime() - load.batchTime.getTime()) / 60000) : 0,
        },
      });
    } else if (transition === "BACK_AT_PLANT") {
      await dispatchEventNotifications({
        companyId: user.companyId,
        plantId: load.order.plantId,
        eventType: "BACK_AT_PLANT",
        orderId: load.orderId,
        loadId: load.id,
        vars: {
          truck: load.truckVehicle?.registration ?? "TM",
          loadNo: load.loadNo,
          plant: load.order.plant.name,
        },
      });
    }
  }

  await reconcileCompanyState(user.companyId, true);
  return jsonOk({ transition, etaMin });
}
