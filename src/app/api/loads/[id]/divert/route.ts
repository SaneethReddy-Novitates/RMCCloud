import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { canAccessPlant, getPlantScopeFilter } from "@/lib/auth/rbac";
import { parseCompanySettings } from "@/lib/domain/settings";
import { estimateTravelMinutes } from "@/lib/domain/geofence";
import { rankDiversionCandidates } from "@/lib/domain/shelf-life";
import { computeConcreteAge } from "@/lib/domain/lifecycles";
import { writeAudit } from "@/lib/auth/session";
import { dispatchEventNotifications } from "@/lib/notifications/service";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession("DIVERT_LOAD");
  if (!auth.ok) return auth.response;
  const { user } = auth;
  const { id } = await context.params;

  const load = await prisma.load.findFirst({
    where: { id, companyId: user.companyId },
    include: { order: { include: { plant: true, site: true } } },
  });
  if (!load || !load.batchTime) return jsonError("Active batched load not found", 404);
  if (!canAccessPlant(user, load.order.plantId)) return jsonError("Forbidden", 403);

  const company = await prisma.company.findUnique({ where: { id: user.companyId } });
  const settings = parseCompanySettings(company?.settings);

  const plantFilter = getPlantScopeFilter(user);
  const otherOrders = await prisma.order.findMany({
    where: {
      companyId: user.companyId,
      ...(plantFilter ? { plantId: plantFilter } : {}),
      id: { not: load.orderId },
      gradeId: load.order.gradeId,
      pourDate: load.order.pourDate,
      siteStatus: "READY",
      status: { in: ["SCHEDULED", "IN_PROGRESS"] },
    },
    include: {
      customer: { select: { name: true } },
      site: true,
      loads: true,
    },
  });

  const curLat = load.lastLat ?? load.order.plant.lat;
  const curLng = load.lastLng ?? load.order.plant.lng;

  const candidates = rankDiversionCandidates({
    sourceOrderId: load.orderId,
    gradeId: load.order.gradeId,
    loadQtyM3: load.batchedQtyM3 ?? load.plannedQtyM3,
    batchTime: load.batchTime,
    effectiveShelfLifeMin: load.effectiveShelfLifeMin ?? settings.shelfLifeMin,
    safetyMarginMin: settings.atRiskSafetyMarginMin,
    candidates: otherOrders.map((o) => {
      const delivered = o.loads.reduce((s, l) => s + (l.deliveredQtyM3 ?? 0), 0);
      return {
        orderId: o.id,
        orderNo: o.orderNo,
        customerName: o.customer.name,
        siteName: o.site.name,
        gradeId: o.gradeId,
        siteStatus: o.siteStatus,
        pourRateM3PerHr: o.pourRateM3PerHr,
        etaMin: estimateTravelMinutes(curLat, curLng, o.site.lat, o.site.lng),
        remainingQtyM3: Math.max(0, o.orderedQtyM3 - delivered),
      };
    }),
  });

  return jsonOk({ candidates });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession("DIVERT_LOAD");
  if (!auth.ok) return auth.response;
  const { user } = auth;
  const { id } = await context.params;

  const body = await req.json().catch(() => null);
  const targetOrderId = String(body?.targetOrderId ?? "");
  if (!targetOrderId) return jsonError("targetOrderId is required.");

  const [load, targetOrder] = await Promise.all([
    prisma.load.findFirst({
      where: { id, companyId: user.companyId },
      include: { order: { include: { site: true, plant: true, loads: true } } },
    }),
    prisma.order.findFirst({
      where: { id: targetOrderId, companyId: user.companyId },
      include: { site: true, loads: true },
    }),
  ]);

  if (!load || !load.batchTime) return jsonError("Batched load not found", 404);
  if (!targetOrder) return jsonError("Target order not found", 404);
  if (!canAccessPlant(user, load.order.plantId) || !canAccessPlant(user, targetOrder.plantId)) {
    return jsonError("Forbidden for source or target plant", 403);
  }
  if (!["BATCHED", "IN_TRANSIT", "AT_SITE"].includes(load.status)) {
    return jsonError(`Cannot divert load from status ${load.status}.`, 409);
  }

  const now = new Date();
  const qty = load.batchedQtyM3 ?? load.plannedQtyM3;
  const etaMin = estimateTravelMinutes(
    load.lastLat ?? load.order.plant.lat,
    load.lastLng ?? load.order.plant.lng,
    targetOrder.site.lat,
    targetOrder.site.lng
  );
  const age = computeConcreteAge({
    batchTime: load.batchTime,
    effectiveAmberMin: load.effectiveAmberMin,
    effectiveRedMin: load.effectiveRedMin,
    effectiveShelfLifeMin: load.effectiveShelfLifeMin,
    now,
  });

  const origMaxSeq = load.order.loads.reduce((m, l) => Math.max(m, l.sequenceNo), 0);
  const targetMaxSeq = targetOrder.loads.reduce((m, l) => Math.max(m, l.sequenceNo), 0);

  const result = await prisma.$transaction(async (tx) => {
    // Record diversion on original load audit & Rejection log (no extra stock deduction FR-STK-04)
    await tx.rejection.create({
      data: {
        companyId: user.companyId,
        loadId: load.id,
        type: "DIVERTED",
        concreteAgeMin: age.ageMin,
        quantityM3: qty,
        reason: String(body?.reason ?? "Diverted to prevent shelf-life expiry"),
        responsibleParty: "CUSTOMER_SITE",
        divertedToOrderId: targetOrder.id,
        recordedById: user.id,
      },
    });

    // Move load to target order keeping original batchTime, truck, driver (FR-SLF-06)
    // Reset leg timestamps so IN_TRANSIT / AT_SITE stage SLAs time the new leg cleanly
    const movedLoad = await tx.load.update({
      where: { id: load.id },
      data: {
        orderId: targetOrder.id,
        sequenceNo: targetMaxSeq + 1,
        divertedFromOrderId: load.orderId,
        status: "IN_TRANSIT",
        leftPlantAt: now,
        reachedSiteAt: null,
        liveEtaMin: etaMin,
        isAtRisk: false,
      },
    });

    await tx.loadEvent.create({
      data: {
        companyId: user.companyId,
        loadId: load.id,
        eventType: "DIVERTED",
        occurredAt: now,
        source: "TAP",
        actorUserId: user.id,
        actorName: user.name,
        notes: `Diverted from ${load.order.orderNo} to ${targetOrder.orderNo}`,
      },
    });

    if (targetOrder.status === "SCHEDULED") {
      await tx.order.update({ where: { id: targetOrder.id }, data: { status: "IN_PROGRESS" } });
    }

    // Offset unbatched planned loads on targetOrder atomically so concurrent batching is never cancelled
    let offsetRemaining = Math.round(qty * 100) / 100;
    const targetPlanned = await tx.load.findMany({
      where: { orderId: targetOrder.id, status: "PLANNED" },
      orderBy: { sequenceNo: "desc" },
    });
    for (const pl of targetPlanned) {
      if (offsetRemaining <= 0.01) break;
      if (pl.plannedQtyM3 <= offsetRemaining + 0.01) {
        const res = await tx.load.updateMany({
          where: { id: pl.id, status: "PLANNED" },
          data: { status: "CANCELLED" },
        });
        if (res.count === 1) {
          offsetRemaining = Math.max(0, Math.round((offsetRemaining - pl.plannedQtyM3) * 100) / 100);
        }
      } else {
        const reducedQty = Math.round((pl.plannedQtyM3 - offsetRemaining) * 100) / 100;
        const res = await tx.load.updateMany({
          where: { id: pl.id, status: "PLANNED" },
          data: { plannedQtyM3: reducedQty },
        });
        if (res.count === 1) {
          offsetRemaining = 0;
        }
      }
    }

    // FR-LIF-02: Add replacement planned load to original order
    const replacement = await tx.load.create({
      data: {
        companyId: user.companyId,
        orderId: load.orderId,
        loadNo: `${load.order.orderNo}-${String(origMaxSeq + 1).padStart(2, "0")}`,
        sequenceNo: origMaxSeq + 1,
        plannedQtyM3: qty,
        plannedBatchAt: new Date(now.getTime() + 15 * 60000),
        recommendedBatchAt: new Date(now.getTime() + 15 * 60000),
        status: "PLANNED",
      },
    });

    return { movedLoad, replacement };
  });

  await writeAudit({
    companyId: user.companyId,
    actorUserId: user.id,
    actorLabel: user.name,
    action: "DIVERT_LOAD",
    entityType: "Load",
    entityId: load.id,
    oldValues: { orderId: load.orderId, orderNo: load.order.orderNo },
    newValues: { orderId: targetOrder.id, orderNo: targetOrder.orderNo, replacementLoadNo: result.replacement.loadNo },
  });

  await dispatchEventNotifications({
    companyId: user.companyId,
    plantId: load.order.plantId,
    eventType: "LOAD_DIVERTED",
    actorUserId: user.id,
    orderId: targetOrder.id,
    loadId: load.id,
    driverId: load.driverId,
    fieldOfficerId: load.order.fieldOfficerId,
    extraFieldOfficerId: targetOrder.fieldOfficerId,
    siteId: targetOrder.siteId,
    vars: { loadNo: load.loadNo, newSite: targetOrder.site.name, eta: `${etaMin} min` },
  });

  return jsonOk(result);
}
