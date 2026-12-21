import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { canAccessPlant, getPlantScopeFilter } from "@/lib/auth/rbac";

export async function GET(req: NextRequest) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { user } = auth;

  const { searchParams } = new URL(req.url);
  const plantId = searchParams.get("plantId");
  if (plantId && !canAccessPlant(user, plantId)) {
    return jsonError("Forbidden for this plant", 403);
  }
  const plantFilter = getPlantScopeFilter(user);

  const loads = await prisma.load.findMany({
    where: {
      companyId: user.companyId,
      status: { in: ["PLANNED", "QUEUED"] },
      order: {
        status: { in: ["SCHEDULED", "IN_PROGRESS", "ON_HOLD"] },
        ...(plantFilter ? { plantId: plantFilter } : {}),
        ...(plantId ? { plantId } : {}),
      },
    },
    include: {
      order: {
        include: {
          plant: { select: { id: true, code: true, name: true } },
          customer: { select: { name: true } },
          site: { select: { name: true } },
          grade: { select: { id: true, code: true } },
          loads: { select: { id: true, status: true } },
        },
      },
      truckVehicle: { select: { id: true, registration: true, capacityM3: true } },
      driver: { select: { id: true, name: true } },
    },
    orderBy: { recommendedBatchAt: "asc" },
  });

  const vehicles = await prisma.vehicle.findMany({
    where: {
      companyId: user.companyId,
      type: "TRANSIT_MIXER",
      status: "AVAILABLE",
      isActive: true,
      ...(plantFilter ? { homePlantId: plantFilter } : {}),
    },
    orderBy: { registration: "asc" },
  });

  const now = Date.now();
  const queue = loads.map((l) => {
    const hasBatchedEarlier = l.order.loads.some((ol) =>
      ["BATCHED", "IN_TRANSIT", "AT_SITE", "POURING", "POURED", "DELIVERED", "RETURNED"].includes(
        ol.status
      )
    );
    const siteAllowsBatch =
      l.order.siteStatus === "READY" ||
      (hasBatchedEarlier && l.order.siteStatus !== "HOLD");
    const minutesUntilBatch = Math.round((l.recommendedBatchAt.getTime() - now) / 60000);

    return {
      ...l,
      siteAllowsBatch,
      minutesUntilBatch,
      waitingForSite: !siteAllowsBatch,
    };
  });

  return jsonOk({ queue, vehicles });
}
