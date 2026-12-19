import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { canAccessPlant, hasRole } from "@/lib/auth/rbac";
import { validateSiteReadyChecks, SITE_HOLD_REASONS } from "@/lib/domain/lifecycles";
import { writeAudit } from "@/lib/auth/session";
import { dispatchEventNotifications } from "@/lib/notifications/service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession("SET_SITE_STATUS");
  if (!auth.ok) return auth.response;
  const { user } = auth;
  const { id } = await context.params;

  const body = await req.json().catch(() => null);
  if (!body?.siteStatus) return jsonError("siteStatus (READY or HOLD) is required.");

  const order = await prisma.order.findFirst({
    where: { id, companyId: user.companyId },
    include: { site: true, loads: { orderBy: { sequenceNo: "asc" } } },
  });
  if (!order) return jsonError("Order not found", 404);
  if (!canAccessPlant(user, order.plantId)) return jsonError("Forbidden for this plant", 403);
  if (
    hasRole(user, "FIELD_OFFICER") &&
    !hasRole(user, "ADMIN", "DISPATCHER", "PLANT_MANAGER") &&
    order.fieldOfficerId !== user.id
  ) {
    return jsonError("Field officers can only update site status on their assigned orders.", 403);
  }

  const target = String(body.siteStatus) as "READY" | "HOLD";
  const now = new Date();

  if (target === "READY") {
    const check = validateSiteReadyChecks(body.checks);
    if (!check.ok) return jsonError(check.error!, 400);

    const restoredStatus =
      order.status === "ON_HOLD" ? order.previousStatus ?? "SCHEDULED" : order.status;

    const nextPlanned = order.loads.find((l) => l.status === "PLANNED" && l.truckVehicleId);

    await prisma.$transaction(async (tx) => {
      await tx.order.update({
        where: { id: order.id },
        data: {
          siteStatus: "READY",
          siteReadyChecks: body.checks,
          siteHoldReason: null,
          siteHoldNotes: null,
          status: restoredStatus,
          previousStatus: null,
          siteStatusUpdatedById: user.id,
          siteStatusUpdatedByName: user.name,
          siteStatusUpdatedAt: now,
        },
      });
      if (nextPlanned) {
        await tx.load.update({
          where: { id: nextPlanned.id },
          data: { status: "QUEUED" },
        });
      }
    });

    await writeAudit({
      companyId: user.companyId,
      actorUserId: user.id,
      actorLabel: user.name,
      action: "SITE_READY",
      entityType: "Order",
      entityId: order.id,
      oldValues: { siteStatus: order.siteStatus, status: order.status },
      newValues: { siteStatus: "READY", status: restoredStatus, checks: body.checks },
    });

    await dispatchEventNotifications({
      companyId: user.companyId,
      plantId: order.plantId,
      eventType: "SITE_READY",
      actorUserId: user.id,
      orderId: order.id,
      vars: {
        site: order.site.name,
        orderNo: order.orderNo,
        n: nextPlanned?.sequenceNo ?? 1,
      },
    });

    return jsonOk({ siteStatus: "READY", orderStatus: restoredStatus });
  }

  if (target === "HOLD") {
    const reason = String(body.reason ?? "").trim();
    const notes = String(body.notes ?? "").trim();
    if (!SITE_HOLD_REASONS.includes(reason as any)) {
      return jsonError(`Hold reason must be one of: ${SITE_HOLD_REASONS.join(", ")}`);
    }
    if (reason === "OTHER" && !notes) {
      return jsonError("Notes are mandatory when hold reason is OTHER.");
    }

    const prevStatus = order.status === "ON_HOLD" ? order.previousStatus ?? "SCHEDULED" : order.status;
    const inFlightLoads = order.loads.filter((l) =>
      ["BATCHED", "IN_TRANSIT", "AT_SITE"].includes(l.status)
    );

    await prisma.$transaction(async (tx) => {
      await tx.order.update({
        where: { id: order.id },
        data: {
          siteStatus: "HOLD",
          siteHoldReason: reason,
          siteHoldNotes: notes || null,
          status: "ON_HOLD",
          previousStatus: prevStatus,
          siteStatusUpdatedById: user.id,
          siteStatusUpdatedByName: user.name,
          siteStatusUpdatedAt: now,
        },
      });
      // FR-BAT-09: remove queued loads from batch queue immediately
      await tx.load.updateMany({
        where: { orderId: order.id, status: "QUEUED" },
        data: { status: "PLANNED" },
      });
      // AC-10: mark in-flight loads At-Risk immediately
      if (inFlightLoads.length > 0) {
        await tx.load.updateMany({
          where: { id: { in: inFlightLoads.map((l) => l.id) } },
          data: { isAtRisk: true },
        });
      }
    });

    await writeAudit({
      companyId: user.companyId,
      actorUserId: user.id,
      actorLabel: user.name,
      action: "SITE_HOLD",
      entityType: "Order",
      entityId: order.id,
      oldValues: { siteStatus: order.siteStatus, status: order.status },
      newValues: { siteStatus: "HOLD", reason, notes, atRiskLoads: inFlightLoads.length },
    });

    await dispatchEventNotifications({
      companyId: user.companyId,
      plantId: order.plantId,
      eventType: "SITE_HOLD",
      actorUserId: user.id,
      orderId: order.id,
      driverId: inFlightLoads[0]?.driverId ?? null,
      vars: { site: order.site.name, reason: reason.replace(/_/g, " "), orderNo: order.orderNo },
    });

    return jsonOk({ siteStatus: "HOLD", orderStatus: "ON_HOLD", atRiskCount: inFlightLoads.length });
  }

  return jsonError("Invalid siteStatus value.");
}
