import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { canAccessPlant } from "@/lib/auth/rbac";
import { resolvePlantSettings } from "@/lib/domain/settings";
import { replanQuantitiesForTruckCapacity } from "@/lib/domain/planning";
import { writeAudit } from "@/lib/auth/session";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession("ASSIGN_RESOURCES");
  if (!auth.ok) return auth.response;
  const { user } = auth;
  const { id } = await context.params;

  const body = await req.json().catch(() => null);
  const truckVehicleId = body?.truckVehicleId ? String(body.truckVehicleId) : null;
  const driverId = body?.driverId ? String(body.driverId) : null;

  const load = await prisma.load.findFirst({
    where: { id, companyId: user.companyId },
    include: {
      order: {
        include: {
          plant: true,
          loads: { orderBy: { sequenceNo: "asc" } },
        },
      },
    },
  });
  if (!load) return jsonError("Load not found", 404);
  if (!canAccessPlant(user, load.order.plantId)) return jsonError("Forbidden for this plant", 403);

  let overlapWarning: string | null = null;
  let truckCapacity: number | null = null;

  if (truckVehicleId) {
    const vehicle = await prisma.vehicle.findFirst({
      where: { id: truckVehicleId, companyId: user.companyId, type: "TRANSIT_MIXER" },
    });
    if (!vehicle) return jsonError("Transit mixer not found", 404);
    if (vehicle.status !== "AVAILABLE" || !vehicle.isActive) {
      return jsonError("FR-SET-07: Vehicle in maintenance or inactive cannot be assigned.", 400);
    }
    truckCapacity = vehicle.capacityM3 ?? 7;

    // Overlap check (FR-SCH-07)
    const overlapping = await prisma.load.findFirst({
      where: {
        companyId: user.companyId,
        id: { not: load.id },
        truckVehicleId,
        status: { in: ["QUEUED", "BATCHED", "IN_TRANSIT", "AT_SITE", "POURING"] },
      },
    });
    if (overlapping) {
      overlapWarning = `Truck ${vehicle.registration} is already assigned to active load ${overlapping.loadNo}.`;
    }
  }

  const company = await prisma.company.findUnique({ where: { id: user.companyId } });
  const plantSettings = resolvePlantSettings(company?.settings, load.order.plant.settingOverrides);

  // Check if load should auto-promote from PLANNED -> QUEUED
  const hasBatchedEarlier = load.order.loads.some((l) =>
    ["BATCHED", "IN_TRANSIT", "AT_SITE", "POURING", "POURED", "DELIVERED", "RETURNED"].includes(l.status)
  );
  const nextStatus =
    load.status === "PLANNED" &&
    truckVehicleId &&
    (load.order.siteStatus === "READY" || (hasBatchedEarlier && load.order.siteStatus !== "HOLD"))
      ? "QUEUED"
      : load.status;

  await prisma.$transaction(async (tx) => {
    await tx.load.update({
      where: { id: load.id },
      data: {
        truckVehicleId,
        driverId,
        status: nextStatus,
      },
    });

    // FR-SCH-08: Re-plan unbatched loads if truck capacity differs from plannedQtyM3
    if (
      truckCapacity &&
      ["PLANNED", "QUEUED"].includes(load.status) &&
      Math.abs(truckCapacity - load.plannedQtyM3) > 0.01
    ) {
      const unbatched = load.order.loads.filter((l) => ["PLANNED", "QUEUED"].includes(l.status));
      const idx = unbatched.findIndex((l) => l.id === load.id);
      if (idx >= 0) {
        const newQtys = replanQuantitiesForTruckCapacity({
          targetLoadIndex: idx,
          unbatchedQuantities: unbatched.map((l) => l.plannedQtyM3),
          assignedTruckCapacityM3: truckCapacity,
          defaultTruckCapacityM3: plantSettings.defaultTruckCapacityM3,
        });
        const maxSeq = load.order.loads.reduce((m, l) => Math.max(m, l.sequenceNo), 0);
        let extraSeq = maxSeq;
        for (let i = 0; i < Math.max(unbatched.length, newQtys.length); i++) {
          const existing = unbatched[i];
          const q = newQtys[i];
          if (existing && q != null) {
            await tx.load.update({ where: { id: existing.id }, data: { plannedQtyM3: q } });
          } else if (existing && q == null) {
            await tx.load.update({ where: { id: existing.id }, data: { status: "CANCELLED" } });
          } else if (!existing && q != null) {
            extraSeq += 1;
            await tx.load.create({
              data: {
                companyId: user.companyId,
                orderId: load.orderId,
                loadNo: `${load.order.orderNo}-${String(extraSeq).padStart(2, "0")}`,
                sequenceNo: extraSeq,
                plannedQtyM3: q,
                plannedBatchAt: load.plannedBatchAt,
                recommendedBatchAt: load.recommendedBatchAt,
                status: "PLANNED",
              },
            });
          }
        }
      }
    }
  });

  await writeAudit({
    companyId: user.companyId,
    actorUserId: user.id,
    actorLabel: user.name,
    action: "ASSIGN_LOAD_RESOURCES",
    entityType: "Load",
    entityId: load.id,
    newValues: { truckVehicleId, driverId, overlapWarning },
  });

  return jsonOk({ assigned: true, overlapWarning });
}
