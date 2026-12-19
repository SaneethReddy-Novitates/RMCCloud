import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { canAccessPlant } from "@/lib/auth/rbac";
import { assertOrderTransition } from "@/lib/domain/lifecycles";
import { resolvePlantSettings } from "@/lib/domain/settings";
import { generateLoadPlan } from "@/lib/domain/planning";
import { writeAudit } from "@/lib/auth/session";
import { dispatchEventNotifications } from "@/lib/notifications/service";
import { checkPlantStockShortages } from "@/lib/domain/reconciler";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { user } = auth;
  const { id } = await context.params;

  const order = await prisma.order.findFirst({
    where: { id, companyId: user.companyId },
    include: {
      plant: true,
      customer: true,
      site: { include: { contacts: true } },
      grade: true,
      pumpVehicle: true,
      fieldOfficer: { select: { id: true, name: true, mobile: true } },
      siteTokens: true,
      loads: {
        orderBy: { sequenceNo: "asc" },
        include: {
          truckVehicle: true,
          driver: { select: { id: true, name: true, mobile: true } },
          epod: true,
          rejections: true,
          events: { orderBy: { occurredAt: "asc" } },
        },
      },
    },
  });

  if (!order) return jsonError("Order not found", 404);
  if (!canAccessPlant(user, order.plantId)) return jsonError("Forbidden for this plant", 403);

  const auditTimeline = await prisma.auditEntry.findMany({
    where: { companyId: user.companyId, entityType: "Order", entityId: order.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return jsonOk({ order, auditTimeline });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession("MANAGE_ORDERS");
  if (!auth.ok) return auth.response;
  const { user } = auth;
  const { id } = await context.params;

  const body = await req.json().catch(() => null);
  if (!body) return jsonError("Invalid JSON body");

  const order = await prisma.order.findFirst({
    where: { id, companyId: user.companyId },
    include: { plant: true, site: true, grade: true, loads: { orderBy: { sequenceNo: "asc" } } },
  });
  if (!order) return jsonError("Order not found", 404);
  if (!canAccessPlant(user, order.plantId)) return jsonError("Forbidden for this plant", 403);

  const action = String(body.action ?? "RESCHEDULE");

  if (action === "CANCEL") {
    const reason = String(body.reason ?? "").trim();
    if (!reason) return jsonError("Cancellation reason is mandatory.");
    const inFlight = order.loads.filter((l) =>
      ["BATCHED", "IN_TRANSIT", "AT_SITE", "POURING"].includes(l.status)
    );
    if (inFlight.length > 0) {
      return jsonError(
        `Cannot cancel order while ${inFlight.length} load(s) are in flight. Divert or reject them first (Section 17).`,
        409
      );
    }
    try {
      assertOrderTransition(order.status, "CANCELLED");
    } catch (e: any) {
      return jsonError(e.message, 409);
    }

    await prisma.$transaction(async (tx) => {
      await tx.order.update({
        where: { id: order.id },
        data: { status: "CANCELLED", closeReason: reason },
      });
      await tx.load.updateMany({
        where: { orderId: order.id, status: { in: ["PLANNED", "QUEUED"] } },
        data: { status: "CANCELLED" },
      });
    });

    await writeAudit({
      companyId: user.companyId,
      actorUserId: user.id,
      actorLabel: user.name,
      action: "CANCEL_ORDER",
      entityType: "Order",
      entityId: order.id,
      oldValues: { status: order.status },
      newValues: { status: "CANCELLED", reason },
    });

    await dispatchEventNotifications({
      companyId: user.companyId,
      plantId: order.plantId,
      eventType: "ORDER_CHANGED",
      actorUserId: user.id,
      orderId: order.id,
      fieldOfficerId: order.fieldOfficerId,
      siteId: order.siteId,
      vars: { orderNo: order.orderNo, site: order.site.name, qty: order.orderedQtyM3, grade: order.grade.code, changeType: `cancelled (${reason})` },
    });

    await checkPlantStockShortages(user.companyId, order.plantId);
    return jsonOk({ cancelled: true });
  }

  if (action === "SHORT_CLOSE") {
    const reason = String(body.reason ?? "").trim();
    if (!reason) return jsonError("Short-close reason is mandatory.");
    try {
      assertOrderTransition(order.status, "SHORT_CLOSED");
    } catch (e: any) {
      return jsonError(e.message, 409);
    }

    await prisma.$transaction(async (tx) => {
      await tx.order.update({
        where: { id: order.id },
        data: { status: "SHORT_CLOSED", closeReason: reason },
      });
      await tx.load.updateMany({
        where: { orderId: order.id, status: { in: ["PLANNED", "QUEUED"] } },
        data: { status: "CANCELLED" },
      });
    });

    await writeAudit({
      companyId: user.companyId,
      actorUserId: user.id,
      actorLabel: user.name,
      action: "SHORT_CLOSE_ORDER",
      entityType: "Order",
      entityId: order.id,
      oldValues: { status: order.status },
      newValues: { status: "SHORT_CLOSED", reason },
    });

    await checkPlantStockShortages(user.companyId, order.plantId);
    return jsonOk({ shortClosed: true });
  }

  // RESCHEDULE (FR-SCH-09 & AC-04)
  const company = await prisma.company.findUnique({ where: { id: user.companyId } });
  const plantSettings = resolvePlantSettings(company?.settings, order.plant.settingOverrides);

  const newPourStart = body.pourStartAt ? new Date(body.pourStartAt) : order.pourStartAt;
  const newQty = body.orderedQtyM3 != null ? Number(body.orderedQtyM3) : order.orderedQtyM3;
  const newRate = body.pourRateM3PerHr != null ? Number(body.pourRateM3PerHr) : order.pourRateM3PerHr;

  const committedLoads = order.loads.filter((l) => !["PLANNED", "QUEUED", "CANCELLED"].includes(l.status));
  const committedQty = committedLoads.reduce((s, l) => s + (l.batchedQtyM3 ?? l.plannedQtyM3), 0);
  const remainingQty = Math.max(0, Math.round((newQty - committedQty) * 100) / 100);
  const maxSeq = order.loads.reduce((m, l) => Math.max(m, l.sequenceNo), 0);

  const unbatched = order.loads.filter((l) => ["PLANNED", "QUEUED"].includes(l.status));
  const replanned = generateLoadPlan({
    orderedQtyM3: remainingQty,
    defaultTruckCapacityM3: plantSettings.defaultTruckCapacityM3,
    pourStartAt: newPourStart,
    pourRateM3PerHr: newRate,
    travelTimeMin: order.travelTimeMin,
    batchToDepartureMin: plantSettings.batchToDepartureMin,
    startSequenceNo: maxSeq + 1,
  });

  await prisma.$transaction(async (tx) => {
    await tx.order.update({
      where: { id: order.id },
      data: {
        pourStartAt: newPourStart,
        orderedQtyM3: newQty,
        pourRateM3PerHr: newRate,
      },
    });
    // Update existing unbatched loads in place where count matches, cancel surplus, create extra
    for (let i = 0; i < Math.max(unbatched.length, replanned.length); i++) {
      const existing = unbatched[i];
      const next = replanned[i];
      if (existing && next) {
        await tx.load.update({
          where: { id: existing.id },
          data: {
            plannedQtyM3: next.plannedQtyM3,
            plannedBatchAt: next.plannedBatchAt,
            recommendedBatchAt: next.plannedBatchAt,
          },
        });
      } else if (existing && !next) {
        await tx.load.update({
          where: { id: existing.id },
          data: { status: "CANCELLED" },
        });
      } else if (!existing && next) {
        await tx.load.create({
          data: {
            companyId: user.companyId,
            orderId: order.id,
            loadNo: `${order.orderNo}-${String(next.sequenceNo).padStart(2, "0")}`,
            sequenceNo: next.sequenceNo,
            plannedQtyM3: next.plannedQtyM3,
            plannedBatchAt: next.plannedBatchAt,
            recommendedBatchAt: next.plannedBatchAt,
            status: "PLANNED",
          },
        });
      }
    }
  });

  await writeAudit({
    companyId: user.companyId,
    actorUserId: user.id,
    actorLabel: user.name,
    action: "RESCHEDULE_ORDER",
    entityType: "Order",
    entityId: order.id,
    oldValues: { pourStartAt: order.pourStartAt, orderedQtyM3: order.orderedQtyM3 },
    newValues: { pourStartAt: newPourStart, orderedQtyM3: newQty },
  });

  await dispatchEventNotifications({
    companyId: user.companyId,
    plantId: order.plantId,
    eventType: "ORDER_CHANGED",
    actorUserId: user.id,
    orderId: order.id,
    fieldOfficerId: order.fieldOfficerId,
    siteId: order.siteId,
    vars: { orderNo: order.orderNo, site: order.site.name, qty: newQty, grade: order.grade.code, changeType: "rescheduled" },
  });

  await checkPlantStockShortages(user.companyId, order.plantId);
  return jsonOk({ rescheduled: true });
}
