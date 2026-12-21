import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { resolveEffectiveShelfLife, resolvePlantSettings } from "@/lib/domain/settings";
import { calculateFeasibility, generateLoadPlan } from "@/lib/domain/planning";

export async function POST(req: NextRequest) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { user } = auth;

  const body = await req.json().catch(() => null);
  if (!body) return jsonError("Invalid JSON body");

  const { plantId, siteId, gradeId, orderedQtyM3, pourStartAt, pourRateM3PerHr, travelTimeMin } = body;
  const [company, plant, site, grade] = await Promise.all([
    prisma.company.findUnique({ where: { id: user.companyId } }),
    plantId ? prisma.plant.findFirst({ where: { id: String(plantId), companyId: user.companyId } }) : null,
    siteId ? prisma.site.findFirst({ where: { id: String(siteId), companyId: user.companyId } }) : null,
    gradeId ? prisma.grade.findFirst({ where: { id: String(gradeId), companyId: user.companyId } }) : null,
  ]);

  if (!company) return jsonError("Company not found", 404);

  const plantSettings = resolvePlantSettings(company.settings, plant?.settingOverrides);
  const shelfLife = resolveEffectiveShelfLife(company.settings, plant?.settingOverrides, grade);
  const travel = Number(travelTimeMin ?? site?.defaultTravelMin ?? 25);
  const rate = Math.max(1, Number(pourRateM3PerHr ?? 21));
  const qty = Math.max(0.5, Number(orderedQtyM3 ?? 7));

  const feasibility = calculateFeasibility({
    defaultTruckCapacityM3: plantSettings.defaultTruckCapacityM3,
    pourRateM3PerHr: rate,
    travelTimeMin: travel,
    batchToDepartureMin: plantSettings.batchToDepartureMin,
    siteSetupAllowanceMin: plantSettings.siteSetupAllowanceMin,
    shelfLifeMin: shelfLife.shelfLifeMin,
  });

  const loadPlan = generateLoadPlan({
    orderedQtyM3: qty,
    defaultTruckCapacityM3: plantSettings.defaultTruckCapacityM3,
    pourStartAt: pourStartAt ? new Date(pourStartAt) : new Date(),
    pourRateM3PerHr: rate,
    travelTimeMin: travel,
    batchToDepartureMin: plantSettings.batchToDepartureMin,
  });

  return jsonOk({ feasibility, loadPlan, shelfLife, travelTimeMin: travel });
}
