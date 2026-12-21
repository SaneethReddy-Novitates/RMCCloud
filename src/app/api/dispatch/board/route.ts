import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { canAccessPlant, getPlantScopeFilter } from "@/lib/auth/rbac";
import { reconcileCompanyState } from "@/lib/domain/reconciler";
import { ACTIVE_CLOCK_LOAD_STATUSES, computeConcreteAge } from "@/lib/domain/lifecycles";
import { parseCompanySettings } from "@/lib/domain/settings";
import { evaluateStageSla, SLA_STAGE_KEYS } from "@/lib/domain/sla";

export async function GET(req: NextRequest) {
  const auth = await requireSession("VIEW_DISPATCH_BOARD");
  if (!auth.ok) return auth.response;
  const { user } = auth;

  await reconcileCompanyState(user.companyId);

  const { searchParams } = new URL(req.url);
  const plantId = searchParams.get("plantId");
  if (plantId && !canAccessPlant(user, plantId)) {
    return jsonError("Forbidden for this plant", 403);
  }
  const plantFilter = getPlantScopeFilter(user);

  const plantWhere = plantId
    ? { plantId }
    : plantFilter
    ? { plantId: plantFilter }
    : {};

  const [company, plants, orders, activeLoads, unreadNotifications] = await Promise.all([
    prisma.company.findUnique({ where: { id: user.companyId } }),
    prisma.plant.findMany({
      where: {
        companyId: user.companyId,
        isActive: true,
        ...(plantFilter ? { id: plantFilter } : {}),
      },
      orderBy: { code: "asc" },
    }),
    prisma.order.findMany({
      where: {
        companyId: user.companyId,
        ...plantWhere,
        status: { not: "CANCELLED" },
      },
      include: {
        plant: { select: { id: true, code: true, name: true, lat: true, lng: true } },
        customer: { select: { name: true } },
        site: { select: { id: true, name: true, lat: true, lng: true, geofenceRadiusM: true } },
        grade: { select: { id: true, code: true, materialCostPerM3: true } },
        fieldOfficer: { select: { id: true, name: true } },
        siteTokens: true,
        loads: {
          orderBy: { sequenceNo: "asc" },
          include: {
            truckVehicle: { select: { id: true, registration: true, capacityM3: true } },
            driver: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: [{ pourDate: "desc" }, { pourStartAt: "asc" }],
    }),
    prisma.load.findMany({
      where: {
        companyId: user.companyId,
        status: { in: SLA_STAGE_KEYS },
        order: plantWhere,
      },
      include: {
        order: {
          include: {
            customer: { select: { name: true } },
            site: { select: { id: true, name: true, lat: true, lng: true } },
            grade: { select: { id: true, code: true, materialCostPerM3: true } },
            plant: { select: { id: true, code: true, name: true, lat: true, lng: true } },
          },
        },
        truckVehicle: { select: { id: true, registration: true } },
        driver: { select: { id: true, name: true } },
      },
      orderBy: [{ isAtRisk: "desc" }, { batchTime: "asc" }],
    }),
    prisma.notification.count({
      where: { companyId: user.companyId, recipientUserId: user.id, channel: "IN_APP", readAt: null },
    }),
  ]);

  const now = new Date();
  const companySettings = parseCompanySettings(company?.settings);
  const enrichedActive = activeLoads.map((l) => {
    const age = computeConcreteAge({
      batchTime: l.batchTime,
      effectiveAmberMin: l.effectiveAmberMin,
      effectiveRedMin: l.effectiveRedMin,
      effectiveShelfLifeMin: l.effectiveShelfLifeMin,
      ageFrozenAt: l.ageFrozenAt,
      now,
    });
    const sla = evaluateStageSla({
      load: l,
      stageSlas: companySettings.stageSlas,
      stageSlaL2GraceMin: companySettings.stageSlaL2GraceMin,
      now,
    });
    return { ...l, ageMin: age.ageMin, remainingMin: age.remainingMin, ageState: age.ageState, sla };
  });

  const clockActive = enrichedActive.filter((l) => ACTIVE_CLOCK_LOAD_STATUSES.includes(l.status));
  const counts = {
    GREEN: clockActive.filter((l) => l.ageState === "GREEN").length,
    AMBER: clockActive.filter((l) => l.ageState === "AMBER").length,
    RED: clockActive.filter((l) => l.ageState === "RED").length,
    EXPIRED: clockActive.filter((l) => l.ageState === "EXPIRED").length,
    AT_RISK: clockActive.filter((l) => l.isAtRisk).length,
    ON_HOLD: orders.filter((o) => o.status === "ON_HOLD").length,
    SLA_L1: enrichedActive.filter((l) => l.sla?.level === "LEVEL_1").length,
    SLA_L2: enrichedActive.filter((l) => l.sla?.level === "LEVEL_2").length,
  };

  return jsonOk({
    serverTime: now.toISOString(),
    plants,
    counts,
    atRiskLoads: enrichedActive.filter((l) => l.isAtRisk || l.ageState === "EXPIRED"),
    activeLoads: enrichedActive,
    orders,
    unreadNotifications,
  });
}
