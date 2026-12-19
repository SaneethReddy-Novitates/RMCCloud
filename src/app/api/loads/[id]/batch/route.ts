import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { canAccessPlant, canPerform } from "@/lib/auth/rbac";
import { resolveEffectiveShelfLife } from "@/lib/domain/settings";
import { writeAudit } from "@/lib/auth/session";
import { dispatchEventNotifications } from "@/lib/notifications/service";
import { checkPlantStockShortages } from "@/lib/domain/reconciler";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { user } = auth;
  const { id } = await context.params;

  const body = await req.json().catch(() => ({}));
  const isOverride = Boolean(body?.override);
  const overrideReason = String(body?.overrideReason ?? "").trim();

  if (isOverride) {
    if (!canPerform(user, "OVERRIDE_BATCH")) {
      return jsonError("Only Dispatcher or Plant Manager can override site-ready gate.", 403);
    }
    if (!overrideReason) {
      return jsonError("Override reason is mandatory (FR-BAT-06).", 400);
    }
  } else if (!canPerform(user, "MARK_BATCHED")) {
    return jsonError("Only Batching Operator or Plant Manager can mark loads batched.", 403);
  }

  const load = await prisma.load.findFirst({
    where: { id, companyId: user.companyId },
    include: {
      order: {
        include: {
          plant: true,
          site: true,
          grade: true,
          loads: { select: { id: true, status: true } },
        },
      },
    },
  });
  if (!load) return jsonError("Load not found", 404);
  if (!canAccessPlant(user, load.order.plantId)) return jsonError("Forbidden for this plant", 403);

  if (!["PLANNED", "QUEUED"].includes(load.status)) {
    return jsonError(`Load cannot be batched from status ${load.status}.`, 409);
  }

  // Site-ready gate check (FR-BAT-03/05/06)
  const hasBatchedEarlier = load.order.loads.some((l) =>
    ["BATCHED", "IN_TRANSIT", "AT_SITE", "POURING", "POURED", "DELIVERED", "RETURNED"].includes(l.status)
  );
  const siteAllows =
    load.order.siteStatus === "READY" ||
    (hasBatchedEarlier && load.order.siteStatus !== "HOLD");

  if (!siteAllows && !isOverride) {
    return jsonError(
      "Site is not ready (or on hold). Batching is blocked unless Dispatcher/Plant Manager overrides with a reason.",
      409
    );
  }

  const truckVehicleId = body?.truckVehicleId ? String(body.truckVehicleId) : load.truckVehicleId;
  if (!truckVehicleId) {
    return jsonError("Confirm or select a transit mixer before batching (FR-BAT-07).", 400);
  }

  const truck = await prisma.vehicle.findFirst({
    where: { id: truckVehicleId, companyId: user.companyId, status: "AVAILABLE", isActive: true },
  });
  if (!truck) return jsonError("Selected transit mixer is unavailable.", 400);

  // FR-BAT-08: Approved mix design mandatory
  const approvedMix = await prisma.mixDesign.findFirst({
    where: {
      companyId: user.companyId,
      plantId: load.order.plantId,
      gradeId: load.order.gradeId,
      status: "APPROVED",
    },
    include: { lines: true },
  });

  if (!approvedMix) {
    return jsonError(
      `No approved mix design for ${load.order.grade.code} at ${load.order.plant.name}. Contact the plant manager.`,
      422
    );
  }

  const company = await prisma.company.findUnique({ where: { id: user.companyId } });
  const shelfLife = resolveEffectiveShelfLife(
    company?.settings,
    load.order.plant.settingOverrides,
    load.order.grade
  );

  const batchedQty =
    body?.batchedQtyM3 !== undefined && body?.batchedQtyM3 !== null && body?.batchedQtyM3 !== ""
      ? Number(body.batchedQtyM3)
      : load.plannedQtyM3;
  if (!Number.isFinite(batchedQty) || batchedQty <= 0) {
    return jsonError("Actual batched quantity must be greater than 0 m³.", 400);
  }
  const now = new Date();
  const otpPlain = String(Math.floor(1000 + Math.random() * 9000));
  const otpHash = await bcrypt.hash(otpPlain, 6);

  // Atomic batch + stock deduction (FR-BAT-07, FR-STK-02)
  const updated = await prisma.$transaction(async (tx) => {
    const updatedLoad = await tx.load.update({
      where: { id: load.id },
      data: {
        status: "BATCHED",
        truckVehicleId: truck.id,
        batchedQtyM3: batchedQty,
        batchTime: now,
        effectiveShelfLifeMin: shelfLife.shelfLifeMin,
        effectiveAmberMin: shelfLife.amberMin,
        effectiveRedMin: shelfLife.redMin,
        ageState: "GREEN",
        overrideReason: isOverride ? overrideReason : null,
        deliveryOtpPlain: otpPlain,
        deliveryOtpHash: otpHash,
        lastLat: load.order.plant.lat,
        lastLng: load.order.plant.lng,
        lastLocationAt: now,
      },
    });

    await tx.loadEvent.create({
      data: {
        companyId: user.companyId,
        loadId: load.id,
        eventType: isOverride ? "BATCHED_OVERRIDE" : "BATCHED",
        occurredAt: now,
        source: "TAP",
        actorUserId: user.id,
        actorName: user.name,
        notes: isOverride ? overrideReason : undefined,
      },
    });

    if (load.order.status === "SCHEDULED") {
      await tx.order.update({
        where: { id: load.orderId },
        data: { status: "IN_PROGRESS" },
      });
    }

    // Deduct stock per approved mix design (FR-STK-02)
    for (const line of approvedMix.lines) {
      const deduction = Math.round(line.qtyPerM3 * batchedQty * 1000) / 1000;
      await tx.stockMovement.create({
        data: {
          companyId: user.companyId,
          plantId: load.order.plantId,
          materialId: line.materialId,
          qtyDelta: -deduction,
          type: "BATCH",
          referenceType: "LOAD",
          referenceId: load.loadNo,
          notes: `Batched ${batchedQty} m³ ${load.order.grade.code}`,
          createdById: user.id,
        },
      });
      await tx.plantMaterial.updateMany({
        where: { plantId: load.order.plantId, materialId: line.materialId },
        data: { currentStockCache: { decrement: deduction } },
      });
    }

    return updatedLoad;
  });

  await writeAudit({
    companyId: user.companyId,
    actorUserId: user.id,
    actorLabel: user.name,
    action: isOverride ? "BATCH_LOAD_OVERRIDE" : "BATCH_LOAD",
    entityType: "Load",
    entityId: load.id,
    newValues: {
      loadNo: load.loadNo,
      batchedQty,
      truck: truck.registration,
      shelfLife,
      overrideReason: isOverride ? overrideReason : undefined,
    },
  });

  const batchTimeStr = new Intl.DateTimeFormat("en-GB", {
    timeZone: user.timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(now);

  await dispatchEventNotifications({
    companyId: user.companyId,
    plantId: load.order.plantId,
    eventType: "LOAD_BATCHED",
    actorUserId: user.id,
    orderId: load.orderId,
    loadId: load.id,
    driverId: load.driverId,
    fieldOfficerId: load.order.fieldOfficerId,
    siteId: load.order.siteId,
    vars: {
      loadNo: load.loadNo,
      qty: batchedQty,
      grade: load.order.grade.code,
      site: load.order.site.name,
      truck: truck.registration,
      time: batchTimeStr,
    },
  });

  await checkPlantStockShortages(user.companyId, load.order.plantId);

  return jsonOk({ load: updated, deliveryOtp: otpPlain });
}
