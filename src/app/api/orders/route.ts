import { NextRequest } from "next/server";
import crypto from "crypto";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { canAccessPlant, getPlantScopeFilter, hasRole } from "@/lib/auth/rbac";
import { resolveEffectiveShelfLife, resolvePlantSettings } from "@/lib/domain/settings";
import { calculateFeasibility, generateLoadPlan } from "@/lib/domain/planning";
import { writeAudit } from "@/lib/auth/session";
import { dispatchEventNotifications } from "@/lib/notifications/service";
import { checkPlantStockShortages } from "@/lib/domain/reconciler";

export async function GET(req: NextRequest) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { user } = auth;

  const { searchParams } = new URL(req.url);
  const plantId = searchParams.get("plantId");
  const date = searchParams.get("date");
  const search = searchParams.get("search")?.trim();

  const plantFilter = getPlantScopeFilter(user);
  const where: Record<string, unknown> = {
    companyId: user.companyId,
    ...(plantFilter ? { plantId: plantFilter } : {}),
    ...(plantId && canAccessPlant(user, plantId) ? { plantId } : {}),
    ...(date ? { pourDate: date } : {}),
  };

  if (hasRole(user, "FIELD_OFFICER") && !hasRole(user, "ADMIN", "DISPATCHER", "PLANT_MANAGER", "MD")) {
    where.fieldOfficerId = user.id;
  }

  if (search) {
    where.OR = [
      { orderNo: { contains: search, mode: "insensitive" } },
      { customer: { name: { contains: search, mode: "insensitive" } } },
      { site: { name: { contains: search, mode: "insensitive" } } },
      { buildRmcRef: { contains: search, mode: "insensitive" } },
    ];
  }

  const orders = await prisma.order.findMany({
    where,
    include: {
      plant: { select: { id: true, code: true, name: true } },
      customer: { select: { id: true, name: true } },
      site: { select: { id: true, name: true, address: true, lat: true, lng: true } },
      grade: { select: { id: true, code: true } },
      pumpVehicle: { select: { id: true, registration: true } },
      fieldOfficer: { select: { id: true, name: true, mobile: true } },
      loads: {
        orderBy: { sequenceNo: "asc" },
        include: {
          truckVehicle: { select: { id: true, registration: true, capacityM3: true } },
          driver: { select: { id: true, name: true } },
        },
      },
      siteTokens: true,
    },
    orderBy: [{ pourDate: "desc" }, { pourStartAt: "asc" }],
  });

  return jsonOk({ orders });
}

export async function POST(req: NextRequest) {
  const auth = await requireSession("MANAGE_ORDERS");
  if (!auth.ok) return auth.response;
  const { user } = auth;

  const body = await req.json().catch(() => null);
  if (!body) return jsonError("Invalid JSON body");

  const {
    plantId,
    customerId,
    siteId,
    gradeId,
    orderedQtyM3,
    pourDate,
    pourStartAt,
    pourRateM3PerHr,
    travelTimeMin,
    pumpRequired,
    pumpVehicleId,
    fieldOfficerId,
    structure,
    instructions,
    buildRmcRef,
    proceedAnyway,
  } = body;

  if (!plantId || !customerId || !siteId || !gradeId || !orderedQtyM3 || !pourDate || !pourStartAt || !pourRateM3PerHr || !fieldOfficerId) {
    return jsonError("All mandatory order fields are required (FR-SCH-01).");
  }
  if (
    !Number.isFinite(Number(orderedQtyM3)) ||
    Number(orderedQtyM3) <= 0 ||
    !Number.isFinite(Number(pourRateM3PerHr)) ||
    Number(pourRateM3PerHr) <= 0
  ) {
    return jsonError("Ordered quantity and pour rate must be greater than 0.", 400);
  }

  if (!canAccessPlant(user, String(plantId))) {
    return jsonError("Forbidden for this plant", 403);
  }

  const [company, plant, site, grade, officer, pump] = await Promise.all([
    prisma.company.findUnique({ where: { id: user.companyId } }),
    prisma.plant.findFirst({ where: { id: String(plantId), companyId: user.companyId } }),
    prisma.site.findFirst({ where: { id: String(siteId), companyId: user.companyId } }),
    prisma.grade.findFirst({ where: { id: String(gradeId), companyId: user.companyId } }),
    prisma.user.findFirst({ where: { id: String(fieldOfficerId), companyId: user.companyId, isActive: true } }),
    pumpRequired && pumpVehicleId
      ? prisma.vehicle.findFirst({ where: { id: String(pumpVehicleId), companyId: user.companyId, type: "PUMP" } })
      : Promise.resolve(null),
  ]);

  if (!company || !plant || !site || !grade) {
    return jsonError("Invalid plant, site, or grade reference.", 404);
  }
  if (site.customerId !== String(customerId)) {
    return jsonError("Customer does not match the selected site.", 400);
  }
  if (!officer) {
    return jsonError("Invalid field officer reference.", 404);
  }
  if (pumpRequired && pumpVehicleId && !pump) {
    return jsonError("Invalid pump vehicle reference.", 404);
  }

  const plantSettings = resolvePlantSettings(company.settings, plant.settingOverrides);
  const shelfLife = resolveEffectiveShelfLife(company.settings, plant.settingOverrides, grade);
  const travel = Number(travelTimeMin ?? site.defaultTravelMin ?? 25);

  const feasibility = calculateFeasibility({
    defaultTruckCapacityM3: plantSettings.defaultTruckCapacityM3,
    pourRateM3PerHr: Number(pourRateM3PerHr),
    travelTimeMin: travel,
    batchToDepartureMin: plantSettings.batchToDepartureMin,
    siteSetupAllowanceMin: plantSettings.siteSetupAllowanceMin,
    shelfLifeMin: shelfLife.shelfLifeMin,
  });

  if (feasibility.status === "WARNING" && !proceedAnyway) {
    return jsonError(
      `Feasibility Warning: needed ${feasibility.neededMin} min exceeds shelf life ${feasibility.shelfLifeMin} min. Tick "Proceed anyway" to save.`,
      422,
      { feasibility }
    );
  }

  const pourStartDate = new Date(pourStartAt);
  const plan = generateLoadPlan({
    orderedQtyM3: Number(orderedQtyM3),
    defaultTruckCapacityM3: plantSettings.defaultTruckCapacityM3,
    pourStartAt: pourStartDate,
    pourRateM3PerHr: Number(pourRateM3PerHr),
    travelTimeMin: travel,
    batchToDepartureMin: plantSettings.batchToDepartureMin,
  });

  const yyMmDd = String(pourDate).replace(/-/g, "").slice(2);

  // Gapless daily sequence (FR-SCH-03)
  const order = await prisma.$transaction(async (tx) => {
    const seqRow = await tx.dailySequence.upsert({
      where: {
        companyId_plantId_dateKey: {
          companyId: user.companyId,
          plantId: plant.id,
          dateKey: yyMmDd,
        },
      },
      update: { lastSeq: { increment: 1 } },
      create: { companyId: user.companyId, plantId: plant.id, dateKey: yyMmDd, lastSeq: 1 },
    });

    const orderNo = `${plant.code}-${yyMmDd}-${String(seqRow.lastSeq).padStart(3, "0")}`;
    const endOfDay = new Date(`${pourDate}T23:59:59+05:30`);

    return tx.order.create({
      data: {
        companyId: user.companyId,
        orderNo,
        plantId: plant.id,
        customerId: String(customerId),
        siteId: site.id,
        gradeId: grade.id,
        orderedQtyM3: Number(orderedQtyM3),
        pourDate: String(pourDate),
        pourStartAt: pourStartDate,
        pourRateM3PerHr: Number(pourRateM3PerHr),
        travelTimeMin: travel,
        pumpRequired: Boolean(pumpRequired),
        pumpVehicleId: pumpRequired && pumpVehicleId ? String(pumpVehicleId) : null,
        fieldOfficerId: String(fieldOfficerId),
        structure: structure ? String(structure) : null,
        instructions: instructions ? String(instructions) : null,
        buildRmcRef: buildRmcRef ? String(buildRmcRef) : null,
        feasibilityStatus: feasibility.status,
        feasibilityNeededMin: Math.round(feasibility.neededMin),
        feasibilityProceededAnyway: Boolean(proceedAnyway),
        loads: {
          create: plan.map((p) => ({
            companyId: user.companyId,
            loadNo: `${orderNo}-${String(p.sequenceNo).padStart(2, "0")}`,
            sequenceNo: p.sequenceNo,
            plannedQtyM3: p.plannedQtyM3,
            plannedBatchAt: p.plannedBatchAt,
            recommendedBatchAt: p.plannedBatchAt,
            status: "PLANNED",
          })),
        },
        siteTokens: {
          create: [
            {
              companyId: user.companyId,
              purpose: "SITE_READY",
              token: crypto.randomBytes(16).toString("hex"),
              expiresAt: endOfDay,
            },
            {
              companyId: user.companyId,
              purpose: "TRACK_TRUCK",
              token: crypto.randomBytes(16).toString("hex"),
              expiresAt: endOfDay,
            },
          ],
        },
      },
      include: { loads: true, siteTokens: true },
    });
  });

  await writeAudit({
    companyId: user.companyId,
    actorUserId: user.id,
    actorLabel: user.name,
    action: "CREATE_ORDER",
    entityType: "Order",
    entityId: order.id,
    newValues: { orderNo: order.orderNo, orderedQtyM3: order.orderedQtyM3, loads: order.loads.length },
  });

  await dispatchEventNotifications({
    companyId: user.companyId,
    plantId: plant.id,
    eventType: "ORDER_CHANGED",
    actorUserId: user.id,
    orderId: order.id,
    fieldOfficerId: order.fieldOfficerId,
    siteId: site.id,
    vars: {
      orderNo: order.orderNo,
      site: site.name,
      qty: order.orderedQtyM3,
      grade: grade.code,
      changeType: "scheduled",
    },
  });

  await checkPlantStockShortages(user.companyId, plant.id);

  return jsonOk({ order, feasibility }, 201);
}
