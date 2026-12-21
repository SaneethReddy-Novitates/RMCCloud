import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { canAccessPlant } from "@/lib/auth/rbac";
import { parseCompanySettings } from "@/lib/domain/settings";
import { ACTIVE_CLOCK_LOAD_STATUSES } from "@/lib/domain/lifecycles";
import { applyRetarderExtension } from "@/lib/domain/shelf-life";
import { reconcileCompanyState } from "@/lib/domain/reconciler";
import { writeAudit } from "@/lib/auth/session";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession("APPROVE_RETARDER");
  if (!auth.ok) return auth.response;
  const { user } = auth;
  const { id } = await context.params;

  const body = await req.json().catch(() => ({}));
  const load = await prisma.load.findFirst({
    where: { id, companyId: user.companyId },
    include: { order: true },
  });
  if (!load || !load.batchTime) return jsonError("Batched load not found", 404);
  if (!canAccessPlant(user, load.order.plantId)) return jsonError("Forbidden", 403);
  if (!ACTIVE_CLOCK_LOAD_STATUSES.includes(load.status)) {
    return jsonError(`Cannot approve retarder extension for load in status ${load.status}.`, 409);
  }

  const company = await prisma.company.findUnique({ where: { id: user.companyId } });
  const settings = parseCompanySettings(company?.settings);
  const requested = Number(body?.extensionMin ?? settings.retarderExtensionMin);

  const res = applyRetarderExtension({
    currentShelfLifeMin: load.effectiveShelfLifeMin ?? settings.shelfLifeMin,
    currentAmberMin: load.effectiveAmberMin ?? settings.amberThresholdMin,
    currentRedMin: load.effectiveRedMin ?? settings.redThresholdMin,
    existingExtensionMin: load.retarderExtensionMin,
    requestedExtensionMin: requested,
    maxTotalExtensionMin: settings.retarderMaxExtensionMin,
  });

  if (!res.ok) return jsonError(res.error, 400);

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.load.update({
      where: { id: load.id },
      data: {
        effectiveShelfLifeMin: res.newShelfLifeMin,
        effectiveAmberMin: res.newAmberMin,
        effectiveRedMin: res.newRedMin,
        retarderExtensionMin: res.totalExtensionMin,
        retarderApprovedById: user.id,
        retarderApprovedAt: now,
        amberNotifiedAt: null,
        redNotifiedAt: null,
        expiredNotifiedAt: null,
      },
    });
    await tx.loadEvent.create({
      data: {
        companyId: user.companyId,
        loadId: load.id,
        eventType: "RETARDER_APPROVED",
        occurredAt: now,
        source: "TAP",
        actorUserId: user.id,
        actorName: user.name,
        notes: `Extended shelf life by +${requested} min (new limit: ${res.newShelfLifeMin} min)`,
      },
    });
    return u;
  });

  await writeAudit({
    companyId: user.companyId,
    actorUserId: user.id,
    actorLabel: user.name,
    action: "APPROVE_RETARDER",
    entityType: "Load",
    entityId: load.id,
    oldValues: { shelfLife: load.effectiveShelfLifeMin },
    newValues: { shelfLife: res.newShelfLifeMin, extension: requested },
  });

  await reconcileCompanyState(user.companyId, true);
  return jsonOk({ load: updated });
}
