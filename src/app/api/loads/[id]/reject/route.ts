import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { canAccessPlant } from "@/lib/auth/rbac";
import { computeConcreteAge } from "@/lib/domain/lifecycles";
import { calculateRejectionCost } from "@/lib/domain/shelf-life";
import { resolvePlantSettings } from "@/lib/domain/settings";
import { writeAudit } from "@/lib/auth/session";
import { dispatchEventNotifications } from "@/lib/notifications/service";
import type { ResponsibleParty } from "@prisma/client";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession("REJECT_LOAD");
  if (!auth.ok) return auth.response;
  const { user } = auth;
  const { id } = await context.params;

  const body = await req.json().catch(() => null);
  if (!body) return jsonError("Invalid JSON body");

  const load = await prisma.load.findFirst({
    where: { id, companyId: user.companyId },
    include: { order: { include: { plant: true, site: true, grade: true, loads: true } } },
  });
  if (!load) return jsonError("Load not found", 404);
  if (!canAccessPlant(user, load.order.plantId)) return jsonError("Forbidden", 403);

  // FR-SLF-09: Poured-with-note outcome for expired loads
  if (body.expiredOutcome === "POURED_WITH_NOTE") {
    const note = String(body.notes ?? "").trim();
    if (!note) return jsonError("Note is mandatory for expired load outcome.");
    const updated = await prisma.load.update({
      where: { id: load.id },
      data: { expiredOutcome: "POURED_WITH_NOTE", expiredOutcomeNote: note },
    });
    await writeAudit({
      companyId: user.companyId,
      actorUserId: user.id,
      actorLabel: user.name,
      action: "EXPIRED_LOAD_OUTCOME",
      entityType: "Load",
      entityId: load.id,
      newValues: { expiredOutcome: "POURED_WITH_NOTE", note },
    });
    return jsonOk({ load: updated });
  }

  if (!["BATCHED", "IN_TRANSIT", "AT_SITE", "POURING"].includes(load.status)) {
    return jsonError(`Cannot reject load from status ${load.status}.`, 409);
  }

  const reason = String(body.reason ?? "").trim();
  const responsibleParty = (body.responsibleParty ?? "UNKNOWN") as ResponsibleParty;
  const quantityM3 = Number(body.quantityM3 ?? load.batchedQtyM3 ?? load.plannedQtyM3);
  const notes = body.notes ? String(body.notes) : null;
  const photoUrl = body.photoUrl ? String(body.photoUrl) : null;

  if (!reason) return jsonError("Rejection reason is mandatory (FR-SLF-08).");

  const company = await prisma.company.findUnique({ where: { id: user.companyId } });
  const plantSettings = resolvePlantSettings(company?.settings, load.order.plant.settingOverrides);
  const now = new Date();
  const age = computeConcreteAge({
    batchTime: load.batchTime,
    effectiveAmberMin: load.effectiveAmberMin,
    effectiveRedMin: load.effectiveRedMin,
    effectiveShelfLifeMin: load.effectiveShelfLifeMin,
    now,
  });

  const cost = calculateRejectionCost({
    rejectedQtyM3: quantityM3,
    gradeMaterialCostPerM3: load.order.grade.materialCostPerM3,
    tripCostInr: plantSettings.tripCostInr,
  });

  const origMaxSeq = load.order.loads.reduce((m, l) => Math.max(m, l.sequenceNo), 0);

  const result = await prisma.$transaction(async (tx) => {
    const rejection = await tx.rejection.create({
      data: {
        companyId: user.companyId,
        loadId: load.id,
        type: "REJECTED",
        concreteAgeMin: age.ageMin,
        quantityM3,
        reason,
        responsibleParty,
        notes,
        photoUrl,
        materialCostInr: cost.materialCostInr,
        tripCostInr: cost.tripCostInr,
        recordedById: user.id,
      },
    });

    const updatedLoad = await tx.load.update({
      where: { id: load.id },
      data: {
        status: "REJECTED",
        isAtRisk: false,
        ageFrozenAt: now,
        expiredOutcome: age.ageState === "EXPIRED" ? "REJECTED" : null,
      },
    });

    await tx.loadEvent.create({
      data: {
        companyId: user.companyId,
        loadId: load.id,
        eventType: "REJECTED",
        occurredAt: now,
        source: "TAP",
        actorUserId: user.id,
        actorName: user.name,
        notes: `${reason} (${responsibleParty}) — INR ${cost.totalCostInr}`,
      },
    });

    // FR-LIF-02: Replacement planned load on original order
    const replacement = await tx.load.create({
      data: {
        companyId: user.companyId,
        orderId: load.orderId,
        loadNo: `${load.order.orderNo}-${String(origMaxSeq + 1).padStart(2, "0")}`,
        sequenceNo: origMaxSeq + 1,
        plannedQtyM3: quantityM3,
        plannedBatchAt: new Date(now.getTime() + 15 * 60000),
        recommendedBatchAt: new Date(now.getTime() + 15 * 60000),
        status: "PLANNED",
      },
    });

    return { rejection, updatedLoad, replacement };
  });

  await writeAudit({
    companyId: user.companyId,
    actorUserId: user.id,
    actorLabel: user.name,
    action: "REJECT_LOAD",
    entityType: "Load",
    entityId: load.id,
    newValues: { reason, responsibleParty, quantityM3, cost },
  });

  await dispatchEventNotifications({
    companyId: user.companyId,
    plantId: load.order.plantId,
    eventType: "LOAD_REJECTED",
    actorUserId: user.id,
    orderId: load.orderId,
    loadId: load.id,
    vars: {
      loadNo: load.loadNo,
      reason,
      qty: quantityM3,
      cost: Math.round(cost.totalCostInr).toLocaleString("en-IN"),
    },
  });

  return jsonOk(result);
}
