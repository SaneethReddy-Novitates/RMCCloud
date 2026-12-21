import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { canAccessPlant, hasRole } from "@/lib/auth/rbac";
import { computeConcreteAge } from "@/lib/domain/lifecycles";
import { calculateRejectionCost } from "@/lib/domain/shelf-life";
import { resolvePlantSettings } from "@/lib/domain/settings";
import { writeAudit } from "@/lib/auth/session";
import { dispatchEventNotifications } from "@/lib/notifications/service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession("CAPTURE_EPOD");
  if (!auth.ok) return auth.response;
  const { user } = auth;
  const { id } = await context.params;

  const body = await req.json().catch(() => null);
  if (!body) return jsonError("Invalid JSON body");

  const load = await prisma.load.findFirst({
    where: { id, companyId: user.companyId },
    include: {
      order: { include: { site: true, plant: true, grade: true, loads: true } },
    },
  });
  if (!load) return jsonError("Load not found", 404);
  if (!canAccessPlant(user, load.order.plantId)) return jsonError("Forbidden for this plant", 403);
  const isSupervisor = hasRole(user, "DISPATCHER", "PLANT_MANAGER", "ADMIN");
  if (!isSupervisor) {
    const isAssignedDriver = hasRole(user, "DRIVER") && load.driverId === user.id;
    const isAssignedOfficer = hasRole(user, "FIELD_OFFICER") && load.order.fieldOfficerId === user.id;
    if (!isAssignedDriver && !isAssignedOfficer) {
      return jsonError("Only the assigned driver or field officer can capture e-POD for this load.", 403);
    }
  }
  if (load.status !== "POURED") {
    return jsonError(`e-POD can only be captured when load is POURED (current: ${load.status}).`, 409);
  }

  const receivedQtyM3 = Number(body.receivedQtyM3 ?? load.batchedQtyM3 ?? load.plannedQtyM3);
  const receiverName = String(body.receiverName ?? "").trim();
  const otp = body.otp ? String(body.otp).trim() : "";
  const signatureUrl = body.signatureUrl ? String(body.signatureUrl) : null;
  const photoUrl = body.photoUrl ? String(body.photoUrl) : null;
  const slumpMm = body.slumpMm != null && body.slumpMm !== "" ? Number(body.slumpMm) : null;

  if (!receiverName) return jsonError("Receiver name is required.");
  if (!Number.isFinite(receivedQtyM3) || receivedQtyM3 <= 0) {
    return jsonError("Received quantity must be greater than 0.", 400);
  }
  if (slumpMm !== null && (!Number.isFinite(slumpMm) || slumpMm < 0 || slumpMm > 300)) {
    return jsonError("Slump measurement must be between 0 and 300 mm.", 400);
  }

  let otpVerified = false;
  if (otp) {
    if (load.deliveryOtpHash && (await bcrypt.compare(otp, load.deliveryOtpHash))) {
      otpVerified = true;
    } else if (load.deliveryOtpPlain && otp === load.deliveryOtpPlain) {
      otpVerified = true;
    } else {
      return jsonError("Invalid delivery OTP. Please verify with the site contact.", 400);
    }
  } else if (!signatureUrl) {
    return jsonError("FR-TRP-09: Delivery OTP or receiver signature is required to complete e-POD.", 400);
  }

  const now = new Date();
  const batchedQty = load.batchedQtyM3 ?? load.plannedQtyM3;
  const company = await prisma.company.findUnique({ where: { id: user.companyId } });
  const plantSettings = resolvePlantSettings(company?.settings, load.order.plant.settingOverrides);

  const epod = await prisma.$transaction(async (tx) => {
    const createdEpod = await tx.ePod.create({
      data: {
        companyId: user.companyId,
        loadId: load.id,
        receivedQtyM3,
        otpVerified,
        signatureUrl,
        photoUrl,
        slumpMm,
        receiverName,
        capturedById: user.id,
        capturedAt: now,
      },
    });

    await tx.load.update({
      where: { id: load.id },
      data: {
        status: "DELIVERED",
        deliveredQtyM3: receivedQtyM3,
        deliveredAt: now,
      },
    });

    await tx.loadEvent.create({
      data: {
        companyId: user.companyId,
        loadId: load.id,
        eventType: "DELIVERED",
        occurredAt: now,
        source: "TAP",
        actorUserId: user.id,
        actorName: user.name,
      },
    });

    // Section 17: Partial delivery records part returned without altering stock (FR-STK-03)
    const shortQty = Math.round((batchedQty - receivedQtyM3) * 100) / 100;
    if (shortQty > 0.05) {
      const age = computeConcreteAge({
        batchTime: load.batchTime,
        effectiveAmberMin: load.effectiveAmberMin,
        effectiveRedMin: load.effectiveRedMin,
        effectiveShelfLifeMin: load.effectiveShelfLifeMin,
        ageFrozenAt: load.ageFrozenAt,
        now,
      });
      const cost = calculateRejectionCost({
        rejectedQtyM3: shortQty,
        gradeMaterialCostPerM3: load.order.grade.materialCostPerM3,
        tripCostInr: 0,
      });
      await tx.rejection.create({
        data: {
          companyId: user.companyId,
          loadId: load.id,
          type: "PART_RETURNED",
          concreteAgeMin: age.ageMin,
          quantityM3: shortQty,
          reason: String(body.partReturnReason ?? "Partial delivery accepted by customer"),
          responsibleParty: "CUSTOMER_SITE",
          materialCostInr: cost.materialCostInr,
          tripCostInr: 0,
          recordedById: user.id,
        },
      });
    }

    // Section 5.1: Auto-complete order when all loads finished & delivered >= ordered - 0.5
    const allLoads = await tx.load.findMany({ where: { orderId: load.orderId } });
    const allFinished = allLoads.every((l) =>
      ["DELIVERED", "RETURNED", "DIVERTED", "REJECTED", "CANCELLED"].includes(l.status)
    );
    const totalDelivered = allLoads.reduce((s, l) => s + (l.deliveredQtyM3 ?? 0), 0);
    if (allFinished && totalDelivered >= load.order.orderedQtyM3 - 0.5) {
      await tx.order.update({
        where: { id: load.orderId },
        data: { status: "COMPLETED" },
      });
    }

    return createdEpod;
  });

  await writeAudit({
    companyId: user.companyId,
    actorUserId: user.id,
    actorLabel: user.name,
    action: "CAPTURE_EPOD",
    entityType: "Load",
    entityId: load.id,
    newValues: { receivedQtyM3, otpVerified, receiverName, slumpMm, plantTripCost: plantSettings.tripCostInr },
  });

  await dispatchEventNotifications({
    companyId: user.companyId,
    plantId: load.order.plantId,
    eventType: "EPOD_CAPTURED",
    actorUserId: user.id,
    orderId: load.orderId,
    loadId: load.id,
    fieldOfficerId: load.order.fieldOfficerId,
    siteId: load.order.siteId,
    vars: {
      loadNo: load.loadNo,
      qty: receivedQtyM3,
      site: load.order.site.name,
      receiver: receiverName,
    },
  });

  return jsonOk({ epod });
}
