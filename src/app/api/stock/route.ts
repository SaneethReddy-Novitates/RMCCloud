import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { canAccessPlant, canPerform, getPlantScopeFilter } from "@/lib/auth/rbac";
import { calculateDaysOfCover, evaluateStockCountLine, evaluateStockShortage } from "@/lib/domain/stock";
import { parseCompanySettings } from "@/lib/domain/settings";
import { writeAudit } from "@/lib/auth/session";
import { checkPlantStockShortages } from "@/lib/domain/reconciler";
import { dispatchEventNotifications } from "@/lib/notifications/service";

export async function GET(req: NextRequest) {
  const auth = await requireSession("VIEW_STOCK_REPORTS");
  if (!auth.ok) return auth.response;
  const { user } = auth;

  const { searchParams } = new URL(req.url);
  const plantIdParam = searchParams.get("plantId");
  const plantFilter = getPlantScopeFilter(user);

  const plants = await prisma.plant.findMany({
    where: {
      companyId: user.companyId,
      isActive: true,
      ...(plantFilter ? { id: plantFilter } : {}),
    },
    orderBy: { code: "asc" },
  });

  const activePlantId =
    plantIdParam && canAccessPlant(user, plantIdParam) ? plantIdParam : plants[0]?.id;
  if (!activePlantId) return jsonOk({ plants: [], items: [], movements: [], counts: [], receipts: [] });

  const todayStr = new Intl.DateTimeFormat("en-CA", { timeZone: user.timeZone }).format(new Date());
  const tomorrowStr = new Intl.DateTimeFormat("en-CA", { timeZone: user.timeZone }).format(
    new Date(Date.now() + 86400000)
  );
  const sevenDaysAgo = new Date(Date.now() - 7 * 86400000);
  const todayStart = new Date(`${todayStr}T00:00:00+05:30`);

  const [plantMaterials, approvedMixes, todayUnbatched, tomorrowOrders, movements7d, receipts, counts] =
    await Promise.all([
      prisma.plantMaterial.findMany({
        where: { companyId: user.companyId, plantId: activePlantId },
        include: { material: true },
        orderBy: { material: { code: "asc" } },
      }),
      prisma.mixDesign.findMany({
        where: { companyId: user.companyId, plantId: activePlantId, status: "APPROVED" },
        include: { lines: true },
      }),
      prisma.load.findMany({
        where: {
          companyId: user.companyId,
          status: { in: ["PLANNED", "QUEUED"] },
          order: { plantId: activePlantId, pourDate: todayStr, status: { in: ["SCHEDULED", "IN_PROGRESS", "ON_HOLD"] } },
        },
        include: { order: { select: { gradeId: true } } },
      }),
      prisma.order.findMany({
        where: {
          companyId: user.companyId,
          plantId: activePlantId,
          pourDate: tomorrowStr,
          status: { in: ["SCHEDULED", "ON_HOLD"] },
        },
      }),
      prisma.stockMovement.findMany({
        where: { companyId: user.companyId, plantId: activePlantId, createdAt: { gte: sevenDaysAgo } },
        include: { material: { select: { code: true, name: true, unit: true } } },
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
      prisma.materialReceipt.findMany({
        where: { companyId: user.companyId, plantId: activePlantId },
        include: { material: { select: { code: true, name: true, unit: true } } },
        orderBy: { receivedAt: "desc" },
        take: 50,
      }),
      prisma.stockCount.findMany({
        where: { companyId: user.companyId, plantId: activePlantId },
        include: { lines: { include: { material: true } } },
        orderBy: { startedAt: "desc" },
        take: 20,
      }),
    ]);

  const mixByGrade = new Map(approvedMixes.map((m) => [m.gradeId, m.lines]));

  const items = plantMaterials.map((pm) => {
    let todayReq = 0;
    for (const l of todayUnbatched) {
      const line = mixByGrade.get(l.order.gradeId)?.find((x) => x.materialId === pm.materialId);
      if (line) todayReq += line.qtyPerM3 * l.plannedQtyM3;
    }
    let tomorrowReq = 0;
    for (const o of tomorrowOrders) {
      const line = mixByGrade.get(o.gradeId)?.find((x) => x.materialId === pm.materialId);
      if (line) tomorrowReq += line.qtyPerM3 * o.orderedQtyM3;
    }

    const matMoves = movements7d.filter((m) => m.materialId === pm.materialId && m.type === "BATCH");
    const todayConsumption = Math.abs(
      matMoves.filter((m) => m.createdAt >= todayStart).reduce((s, m) => s + m.qtyDelta, 0)
    );
    const last7dConsumption = Math.abs(matMoves.reduce((s, m) => s + m.qtyDelta, 0));

    const shortage = evaluateStockShortage({
      currentStock: pm.currentStockCache,
      todayRemainingReq: todayReq,
      tomorrowReq,
      safetyBufferQty: pm.safetyBufferQty,
    });

    return {
      plantMaterialId: pm.id,
      materialId: pm.materialId,
      code: pm.material.code,
      name: pm.material.name,
      unit: pm.material.unit,
      storageLocation: pm.storageLocation,
      safetyBufferQty: pm.safetyBufferQty,
      currentStock: Math.round(pm.currentStockCache * 100) / 100,
      todayConsumption: Math.round(todayConsumption * 100) / 100,
      todayReq: Math.round(todayReq * 100) / 100,
      tomorrowReq: Math.round(tomorrowReq * 100) / 100,
      daysOfCover: calculateDaysOfCover(pm.currentStockCache, last7dConsumption),
      isShortage: shortage.isShortage,
      shortfall: shortage.shortfall,
    };
  });

  return jsonOk({ plants, activePlantId, items, movements: movements7d, receipts, counts });
}

export async function POST(req: NextRequest) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { user } = auth;

  const body = await req.json().catch(() => null);
  if (!body?.action) return jsonError("action is required");
  const action = String(body.action);

  if (action === "RECORD_RECEIPT") {
    if (!canPerform(user, "RECORD_RECEIPT")) return jsonError("Forbidden", 403);
    const { plantId, materialId, supplier, vehicleNo, challanQty, receivedQty, challanPhotoUrl } = body;
    if (!plantId || !materialId || !supplier || !vehicleNo || receivedQty == null) {
      return jsonError("plantId, materialId, supplier, vehicleNo, and receivedQty are required.");
    }
    if (!canAccessPlant(user, String(plantId))) return jsonError("Forbidden for this plant", 403);

    const qty = Number(receivedQty);
    const receipt = await prisma.$transaction(async (tx) => {
      const r = await tx.materialReceipt.create({
        data: {
          companyId: user.companyId,
          plantId: String(plantId),
          materialId: String(materialId),
          supplier: String(supplier),
          vehicleNo: String(vehicleNo).toUpperCase(),
          challanQty: Number(challanQty ?? qty),
          receivedQty: qty,
          challanPhotoUrl: challanPhotoUrl ? String(challanPhotoUrl) : null,
          recordedById: user.id,
        },
      });
      await tx.stockMovement.create({
        data: {
          companyId: user.companyId,
          plantId: String(plantId),
          materialId: String(materialId),
          qtyDelta: qty,
          type: "RECEIPT",
          referenceType: "RECEIPT",
          referenceId: r.id,
          notes: `${supplier} / ${vehicleNo}`,
          createdById: user.id,
        },
      });
      await tx.plantMaterial.updateMany({
        where: { plantId: String(plantId), materialId: String(materialId) },
        data: { currentStockCache: { increment: qty } },
      });
      return r;
    });

    await writeAudit({
      companyId: user.companyId,
      actorUserId: user.id,
      actorLabel: user.name,
      action: "RECORD_MATERIAL_RECEIPT",
      entityType: "MaterialReceipt",
      entityId: receipt.id,
      newValues: { supplier, vehicleNo, receivedQty: qty },
    });
    await checkPlantStockShortages(user.companyId, String(plantId));
    return jsonOk({ receipt }, 201);
  }

  if (action === "START_COUNT") {
    if (!canPerform(user, "CREATE_STOCK_COUNT")) return jsonError("Forbidden", 403);
    const plantId = String(body.plantId ?? "");
    if (!canAccessPlant(user, plantId)) return jsonError("Forbidden for this plant", 403);

    const pms = await prisma.plantMaterial.findMany({
      where: { companyId: user.companyId, plantId },
    });

    const count = await prisma.stockCount.create({
      data: {
        companyId: user.companyId,
        plantId,
        startedById: user.id,
        lines: {
          create: pms.map((pm) => ({
            materialId: pm.materialId,
            systemQty: pm.currentStockCache,
          })),
        },
      },
      include: { lines: { include: { material: true } } },
    });
    return jsonOk({ count }, 201);
  }

  if (action === "UPDATE_COUNT_LINES") {
    if (!canPerform(user, "CREATE_STOCK_COUNT")) return jsonError("Forbidden", 403);
    const countId = String(body.countId ?? "");
    const lines = Array.isArray(body.lines) ? body.lines : [];

    const count = await prisma.stockCount.findFirst({
      where: { id: countId, companyId: user.companyId, status: "DRAFT" },
      include: { lines: true },
    });
    if (!count) return jsonError("Draft stock count not found", 404);
    if (!canAccessPlant(user, count.plantId)) return jsonError("Forbidden for this plant", 403);

    const company = await prisma.company.findUnique({ where: { id: user.companyId } });
    const settings = parseCompanySettings(company?.settings);

    for (const l of lines) {
      const existing = count.lines.find((x) => x.id === l.lineId || x.materialId === l.materialId);
      if (!existing || l.countedQty == null || l.countedQty === "") continue;
      const evalRes = evaluateStockCountLine({
        systemQty: existing.systemQty,
        countedQty: Number(l.countedQty),
        varianceAlertPct: settings.stockCountVarianceAlertPct,
      });
      await prisma.stockCountLine.update({
        where: { id: existing.id },
        data: {
          countedQty: Number(l.countedQty),
          varianceQty: evalRes.varianceQty,
          variancePct: evalRes.variancePct,
          flagged: evalRes.flagged,
        },
      });
    }

    const updated = await prisma.stockCount.findUnique({
      where: { id: count.id },
      include: { lines: { include: { material: true } } },
    });
    return jsonOk({ count: updated });
  }

  if (action === "APPROVE_COUNT") {
    if (!canPerform(user, "APPROVE_STOCK_COUNT")) return jsonError("Only Admin or Plant Manager can approve stock counts.", 403);
    const countId = String(body.countId ?? "");
    const count = await prisma.stockCount.findFirst({
      where: { id: countId, companyId: user.companyId, status: "DRAFT" },
      include: { plant: true, lines: { include: { material: true } } },
    });
    if (!count) return jsonError("Draft stock count not found", 404);
    if (!canAccessPlant(user, count.plantId)) return jsonError("Forbidden for this plant", 403);

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.stockCount.update({
        where: { id: count.id },
        data: { status: "APPROVED", approvedById: user.id, approvedAt: now },
      });

      for (const line of count.lines) {
        if (line.varianceQty != null && Math.abs(line.varianceQty) > 0.001) {
          await tx.stockMovement.create({
            data: {
              companyId: user.companyId,
              plantId: count.plantId,
              materialId: line.materialId,
              qtyDelta: line.varianceQty,
              type: "ADJUSTMENT",
              referenceType: "STOCK_COUNT",
              referenceId: count.id,
              notes: `Stock count variance (${line.variancePct}%)`,
              createdById: user.id,
            },
          });
          await tx.plantMaterial.updateMany({
            where: { plantId: count.plantId, materialId: line.materialId },
            data: { currentStockCache: { increment: line.varianceQty } },
          });
        }
      }
    });

    // Notify Plant Manager + MD for flagged variances (FR-STK-08, AC-25)
    for (const line of count.lines.filter((l) => l.flagged)) {
      await dispatchEventNotifications({
        companyId: user.companyId,
        plantId: count.plantId,
        eventType: "STOCK_VARIANCE",
        actorUserId: user.id,
        vars: {
          material: line.material.name,
          plant: count.plant.name,
          variancePct: line.variancePct ?? 0,
          varianceQty: line.varianceQty ?? 0,
          unit: line.material.unit.toLowerCase(),
        },
      });
    }

    await writeAudit({
      companyId: user.companyId,
      actorUserId: user.id,
      actorLabel: user.name,
      action: "APPROVE_STOCK_COUNT",
      entityType: "StockCount",
      entityId: count.id,
      newValues: { flaggedLines: count.lines.filter((l) => l.flagged).length },
    });

    return jsonOk({ approved: true });
  }

  return jsonError(`Unsupported stock action: ${action}`);
}
