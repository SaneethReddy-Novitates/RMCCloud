import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { canAccessPlant, hasRole } from "@/lib/auth/rbac";
import {
  calculateWaitingTime,
  mergeStageTimestamp,
  normalizeEventTimestamp,
} from "@/lib/domain/geofence";
import { parseCompanySettings } from "@/lib/domain/settings";
import { computeConcreteAge } from "@/lib/domain/lifecycles";
import { writeAudit } from "@/lib/auth/session";
import { dispatchEventNotifications } from "@/lib/notifications/service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession("RECORD_STAGE");
  if (!auth.ok) return auth.response;
  const { user } = auth;
  const { id } = await context.params;

  const body = await req.json().catch(() => null);
  const stage = String(body?.stage ?? "");
  const clientEventId = body?.clientEventId ? String(body.clientEventId) : undefined;

  const load = await prisma.load.findFirst({
    where: { id, companyId: user.companyId },
    include: {
      order: { include: { site: true, plant: true, siteTokens: true } },
      truckVehicle: true,
    },
  });
  if (!load) return jsonError("Load not found", 404);
  if (!canAccessPlant(user, load.order.plantId)) return jsonError("Forbidden for this plant", 403);

  // Role ownership checks (FR-ROL-01)
  const isSupervisor = hasRole(user, "DISPATCHER", "PLANT_MANAGER", "ADMIN");
  if (!isSupervisor) {
    if (hasRole(user, "DRIVER") && load.driverId !== user.id && !hasRole(user, "FIELD_OFFICER")) {
      return jsonError("Drivers can only record stages for their own assigned loads.", 403);
    }
    if (
      hasRole(user, "FIELD_OFFICER") &&
      !hasRole(user, "DRIVER") &&
      (load.order.fieldOfficerId !== user.id || !["POUR_STARTED", "POUR_ENDED"].includes(stage))
    ) {
      return jsonError("Field officers can only record Pour Started / Pour Ended on assigned orders.", 403);
    }
  }

  if (clientEventId) {
    const existing = await prisma.loadEvent.findFirst({
      where: { clientEventId, loadId: load.id, companyId: user.companyId },
    });
    if (existing) return jsonOk({ deduplicated: true, event: existing });
  }

  const serverNow = new Date();
  const { effectiveTime, clockSkewFlag } = normalizeEventTimestamp(
    body?.occurredAt ? new Date(body.occurredAt) : serverNow,
    serverNow
  );

  const company = await prisma.company.findUnique({ where: { id: user.companyId } });
  const settings = parseCompanySettings(company?.settings);

  const updateData: Record<string, unknown> = {};

  if (stage === "LEFT_PLANT") {
    if (!["BATCHED", "IN_TRANSIT"].includes(load.status)) {
      return jsonError(`Cannot record Left Plant from status ${load.status}.`, 409);
    }
    updateData.leftPlantAt = mergeStageTimestamp(load.leftPlantAt, effectiveTime);
    updateData.status = "IN_TRANSIT";
    updateData.liveEtaMin = load.order.travelTimeMin;
  } else if (stage === "REACHED_SITE") {
    if (!["IN_TRANSIT", "AT_SITE"].includes(load.status)) {
      return jsonError(`Cannot record Reached Site from status ${load.status}.`, 409);
    }
    updateData.reachedSiteAt = mergeStageTimestamp(load.reachedSiteAt, effectiveTime);
    updateData.status = "AT_SITE";
    updateData.liveEtaMin = 0;
    updateData.lastLat = load.order.site.lat;
    updateData.lastLng = load.order.site.lng;
  } else if (stage === "POUR_STARTED") {
    if (!["AT_SITE", "POURING"].includes(load.status)) {
      return jsonError(`Cannot start pour from status ${load.status}.`, 409);
    }
    const pourStart = mergeStageTimestamp(load.pourStartedAt, effectiveTime);
    updateData.pourStartedAt = pourStart;
    updateData.status = "POURING";
    const wait = calculateWaitingTime({
      reachedSiteAt: load.reachedSiteAt,
      pourStartedAt: pourStart,
      freeWaitingTimeMin: settings.freeWaitingTimeMin,
    });
    updateData.waitingMin = wait.waitingMin;
    updateData.billableWaitingMin = wait.billableWaitingMin;
  } else if (stage === "POUR_ENDED") {
    if (!["POURING", "POURED"].includes(load.status)) {
      return jsonError(`Cannot end pour from status ${load.status}.`, 409);
    }
    const pourEnd = mergeStageTimestamp(load.pourEndedAt, effectiveTime);
    updateData.pourEndedAt = pourEnd;
    updateData.ageFrozenAt = pourEnd; // FR-LIF-03: freeze colour at pour end
    updateData.status = "POURED";
    updateData.isAtRisk = false;
  } else if (stage === "BACK_AT_PLANT") {
    if (!["DELIVERED", "REJECTED", "RETURNED"].includes(load.status)) {
      return jsonError(`Cannot record Back at Plant from status ${load.status}.`, 409);
    }
    updateData.returnedAt = mergeStageTimestamp(load.returnedAt, effectiveTime);
    updateData.leftSiteAt = load.leftSiteAt ?? effectiveTime;
    updateData.lastLat = load.order.plant.lat;
    updateData.lastLng = load.order.plant.lng;
    // Section 5.3: Rejected load keeps status Rejected even when returned
    if (load.status === "DELIVERED") {
      updateData.status = "RETURNED";
    }
  } else {
    return jsonError(`Unsupported stage: ${stage}`, 400);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.load.update({ where: { id: load.id }, data: updateData });
    await tx.loadEvent.create({
      data: {
        companyId: user.companyId,
        loadId: load.id,
        eventType: stage,
        occurredAt: effectiveTime,
        source: body?.source === "AUTOMATIC" ? "AUTOMATIC" : "TAP",
        actorUserId: user.id,
        actorName: user.name,
        clockSkewFlag,
        clientEventId,
      },
    });
    return u;
  });

  await writeAudit({
    companyId: user.companyId,
    actorUserId: user.id,
    actorLabel: user.name,
    action: `LOAD_STAGE_${stage}`,
    entityType: "Load",
    entityId: load.id,
    oldValues: { status: load.status },
    newValues: { status: updated.status, occurredAt: effectiveTime, clockSkewFlag },
  });

  const age = computeConcreteAge({
    batchTime: load.batchTime,
    effectiveAmberMin: load.effectiveAmberMin,
    effectiveRedMin: load.effectiveRedMin,
    effectiveShelfLifeMin: load.effectiveShelfLifeMin,
    now: effectiveTime,
  });

  if (stage === "LEFT_PLANT") {
    const trackTok = load.order.siteTokens.find((t) => t.purpose === "TRACK_TRUCK");
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    await dispatchEventNotifications({
      companyId: user.companyId,
      plantId: load.order.plantId,
      eventType: "LEFT_PLANT",
      actorUserId: user.id,
      orderId: load.orderId,
      loadId: load.id,
      fieldOfficerId: load.order.fieldOfficerId,
      siteId: load.order.siteId,
      vars: {
        truck: load.truckVehicle?.registration ?? "TM",
        site: load.order.site.name,
        eta: `${load.order.travelTimeMin} min`,
        link: trackTok ? `${appUrl}/c/track/${trackTok.token}` : appUrl,
      },
    });
  } else if (stage === "REACHED_SITE") {
    await dispatchEventNotifications({
      companyId: user.companyId,
      plantId: load.order.plantId,
      eventType: "REACHED_SITE",
      actorUserId: user.id,
      orderId: load.orderId,
      loadId: load.id,
      fieldOfficerId: load.order.fieldOfficerId,
      vars: {
        truck: load.truckVehicle?.registration ?? "TM",
        site: load.order.site.name,
        age: age.ageMin,
      },
    });
  } else if (stage === "POUR_STARTED" || stage === "POUR_ENDED") {
    await dispatchEventNotifications({
      companyId: user.companyId,
      plantId: load.order.plantId,
      eventType: "POUR_STAGE",
      actorUserId: user.id,
      orderId: load.orderId,
      loadId: load.id,
      driverId: load.driverId,
      fieldOfficerId: load.order.fieldOfficerId,
      fallbackRoles: ["FIELD_OFFICER", "DISPATCHER", "PLANT_MANAGER", "BATCHING_OPERATOR"],
      vars: {
        truck: load.truckVehicle?.registration ?? "TM",
        loadNo: load.loadNo,
        site: load.order.site.name,
        stageLabel: stage === "POUR_STARTED" ? "Pour Started" : "Pour Ended",
        age: age.ageMin,
      },
    });
  } else if (stage === "BACK_AT_PLANT") {
    await dispatchEventNotifications({
      companyId: user.companyId,
      plantId: load.order.plantId,
      eventType: "BACK_AT_PLANT",
      actorUserId: user.id,
      orderId: load.orderId,
      loadId: load.id,
      fallbackRoles: ["DISPATCHER", "BATCHING_OPERATOR", "PLANT_MANAGER"],
      vars: {
        truck: load.truckVehicle?.registration ?? "TM",
        loadNo: load.loadNo,
        plant: load.order.plant.name,
      },
    });
  }

  return jsonOk({ load: updated, clockSkewFlag });
}
