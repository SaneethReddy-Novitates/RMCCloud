import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import {
  normalizeAndValidateShelfLife,
  parseCompanySettings,
} from "@/lib/domain/settings";
import { normalizeAndValidateStageSlas } from "@/lib/domain/sla";
import { writeAudit } from "@/lib/auth/session";
import { canAccessPlant, getPlantScopeFilter } from "@/lib/auth/rbac";

export async function GET() {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { user } = auth;

  const plantFilter = getPlantScopeFilter(user);

  const [company, plants, grades, rules, deliveryLog, auditEntries] = await Promise.all([
    prisma.company.findUnique({ where: { id: user.companyId } }),
    prisma.plant.findMany({
      where: { companyId: user.companyId, ...(plantFilter ? { id: plantFilter } : {}) },
      orderBy: { code: "asc" },
    }),
    prisma.grade.findMany({
      where: { companyId: user.companyId },
      orderBy: { code: "asc" },
    }),
    prisma.notificationRule.findMany({
      where: { companyId: user.companyId },
      orderBy: { eventType: "asc" },
    }),
    prisma.notification.findMany({
      where: { companyId: user.companyId },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.auditEntry.findMany({
      where: { companyId: user.companyId },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);

  return jsonOk({
    company: company
      ? {
          ...company,
          settings: parseCompanySettings(company.settings),
        }
      : null,
    plants,
    grades,
    rules,
    deliveryLog,
    auditEntries,
  });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireSession("MANAGE_MASTER_DATA");
  if (!auth.ok) return auth.response;
  const { user } = auth;

  const body = await req.json().catch(() => null);
  if (!body) return jsonError("Invalid JSON body");

  const level = body.level as "COMPANY" | "PLANT" | "GRADE" | "RULE";

  if (level === "COMPANY") {
    const company = await prisma.company.findUnique({ where: { id: user.companyId } });
    if (!company) return jsonError("Company not found", 404);
    const current = parseCompanySettings(company.settings);
    const next = { ...current, ...(body.settings ?? {}) };

    const check = normalizeAndValidateShelfLife({
      shelfLifeMin: Number(next.shelfLifeMin),
      amberMin: next.amberThresholdMin != null ? Number(next.amberThresholdMin) : null,
      redMin: next.redThresholdMin != null ? Number(next.redThresholdMin) : null,
    });
    if (!check.ok) return jsonError(check.error, 400);

    const truckCap = Number(next.defaultTruckCapacityM3);
    if (!Number.isFinite(truckCap) || truckCap <= 0 || truckCap > 20) {
      return jsonError("Default truck capacity must be greater than 0 and at most 20 m³.", 400);
    }
    next.defaultTruckCapacityM3 = truckCap;

    next.shelfLifeMin = check.shelfLifeMin;
    next.amberThresholdMin = check.amberMin;
    next.redThresholdMin = check.redMin;

    const slaCheck = normalizeAndValidateStageSlas({
      stageSlas: next.stageSlas,
      stageSlaL2GraceMin: next.stageSlaL2GraceMin,
    });
    if (!slaCheck.ok) return jsonError(slaCheck.error, 400);
    next.stageSlas = slaCheck.stageSlas;
    next.stageSlaL2GraceMin = slaCheck.stageSlaL2GraceMin;

    const updated = await prisma.company.update({
      where: { id: user.companyId },
      data: {
        settings: next as object,
        ...(body.baselines ? { baselines: body.baselines } : {}),
      },
    });

    await writeAudit({
      companyId: user.companyId,
      actorUserId: user.id,
      actorLabel: user.name,
      action: "UPDATE_COMPANY_SETTINGS",
      entityType: "Company",
      entityId: user.companyId,
      oldValues: current,
      newValues: next,
    });

    return jsonOk({ settings: next, baselines: updated.baselines });
  }

  if (level === "PLANT") {
    const plantId = String(body.plantId ?? "");
    if (!canAccessPlant(user, plantId)) return jsonError("Forbidden for this plant", 403);
    const plant = await prisma.plant.findFirst({ where: { id: plantId, companyId: user.companyId } });
    if (!plant) return jsonError("Plant not found", 404);

    const overrides = { ...(body.overrides ?? {}) };
    if (overrides.shelfLifeMin != null && overrides.shelfLifeMin !== "") {
      const check = normalizeAndValidateShelfLife({
        shelfLifeMin: Number(overrides.shelfLifeMin),
        amberMin:
          overrides.amberThresholdMin != null && overrides.amberThresholdMin !== ""
            ? Number(overrides.amberThresholdMin)
            : null,
        redMin:
          overrides.redThresholdMin != null && overrides.redThresholdMin !== ""
            ? Number(overrides.redThresholdMin)
            : null,
      });
      if (!check.ok) return jsonError(check.error, 400);
      overrides.shelfLifeMin = check.shelfLifeMin;
      overrides.amberThresholdMin = check.amberMin;
      overrides.redThresholdMin = check.redMin;
    }

    const updated = await prisma.plant.update({
      where: { id: plant.id },
      data: { settingOverrides: overrides },
    });

    await writeAudit({
      companyId: user.companyId,
      actorUserId: user.id,
      actorLabel: user.name,
      action: "UPDATE_PLANT_SETTINGS",
      entityType: "Plant",
      entityId: plant.id,
      oldValues: plant.settingOverrides,
      newValues: overrides,
    });

    return jsonOk({ plant: updated });
  }

  if (level === "GRADE") {
    const gradeId = String(body.gradeId ?? "");
    const grade = await prisma.grade.findFirst({ where: { id: gradeId, companyId: user.companyId } });
    if (!grade) return jsonError("Grade not found", 404);

    let shelfLifeMin: number | null = null;
    let amberMin: number | null = null;
    let redMin: number | null = null;

    if (body.shelfLifeMin != null && body.shelfLifeMin !== "") {
      const check = normalizeAndValidateShelfLife({
        shelfLifeMin: Number(body.shelfLifeMin),
        amberMin: body.amberMin != null && body.amberMin !== "" ? Number(body.amberMin) : null,
        redMin: body.redMin != null && body.redMin !== "" ? Number(body.redMin) : null,
      });
      if (!check.ok) return jsonError(check.error, 400);
      shelfLifeMin = check.shelfLifeMin;
      amberMin = check.amberMin;
      redMin = check.redMin;
    }

    const updated = await prisma.grade.update({
      where: { id: grade.id },
      data: {
        shelfLifeMin,
        amberMin,
        redMin,
        ...(body.materialCostPerM3 != null ? { materialCostPerM3: Number(body.materialCostPerM3) } : {}),
      },
    });

    await writeAudit({
      companyId: user.companyId,
      actorUserId: user.id,
      actorLabel: user.name,
      action: "UPDATE_GRADE_SETTINGS",
      entityType: "Grade",
      entityId: grade.id,
      oldValues: { shelfLifeMin: grade.shelfLifeMin, amberMin: grade.amberMin, redMin: grade.redMin },
      newValues: { shelfLifeMin, amberMin, redMin },
    });

    return jsonOk({ grade: updated });
  }

  if (level === "RULE") {
    const ruleId = String(body.ruleId ?? "");
    const rule = await prisma.notificationRule.findFirst({
      where: { id: ruleId, companyId: user.companyId },
    });
    if (!rule) return jsonError("Rule not found", 404);
    const updated = await prisma.notificationRule.update({
      where: { id: rule.id },
      data: {
        isActive: body.isActive ?? rule.isActive,
        recipientRoles: body.recipientRoles ?? rule.recipientRoles,
        channels: body.channels ?? rule.channels,
        includeSiteContacts: body.includeSiteContacts ?? rule.includeSiteContacts,
      },
    });
    return jsonOk({ rule: updated });
  }

  return jsonError("Unsupported settings level", 400);
}
