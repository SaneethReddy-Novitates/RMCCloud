import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { canAccessPlant, canPerform, getPlantScopeFilter } from "@/lib/auth/rbac";
import { writeAudit } from "@/lib/auth/session";
import { normalizeAndValidateShelfLife } from "@/lib/domain/settings";

export async function GET() {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { user } = auth;
  const plantFilter = getPlantScopeFilter(user);

  const [plants, customers, grades, materials, mixDesigns, vehicles, users] = await Promise.all([
    prisma.plant.findMany({
      where: { companyId: user.companyId, ...(plantFilter ? { id: plantFilter } : {}) },
      orderBy: { code: "asc" },
    }),
    prisma.customer.findMany({
      where: { companyId: user.companyId },
      include: { sites: { include: { contacts: true }, orderBy: { name: "asc" } } },
      orderBy: { name: "asc" },
    }),
    prisma.grade.findMany({
      where: { companyId: user.companyId },
      orderBy: { code: "asc" },
    }),
    prisma.material.findMany({
      where: { companyId: user.companyId },
      orderBy: { code: "asc" },
    }),
    prisma.mixDesign.findMany({
      where: { companyId: user.companyId, ...(plantFilter ? { plantId: plantFilter } : {}) },
      include: {
        plant: { select: { code: true, name: true } },
        grade: { select: { code: true } },
        lines: { include: { material: { select: { code: true, name: true, unit: true } } } },
      },
      orderBy: [{ gradeId: "asc" }, { version: "desc" }],
    }),
    prisma.vehicle.findMany({
      where: { companyId: user.companyId, ...(plantFilter ? { homePlantId: plantFilter } : {}) },
      include: { homePlant: { select: { code: true, name: true } } },
      orderBy: { registration: "asc" },
    }),
    prisma.user.findMany({
      where: { companyId: user.companyId },
      include: { userPlants: { select: { plantId: true } } },
      orderBy: { name: "asc" },
    }),
  ]);

  return jsonOk({ plants, customers, grades, materials, mixDesigns, vehicles, users });
}

export async function POST(req: NextRequest) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { user } = auth;

  const body = await req.json().catch(() => null);
  if (!body?.entity) return jsonError("Missing entity type");

  const entity = String(body.entity);

  if (entity === "APPROVE_MIX_DESIGN") {
    if (!canPerform(user, "APPROVE_MIX_DESIGN")) {
      return jsonError("Forbidden: only Admin, Plant Manager, or QC can approve mix designs.", 403);
    }
    const mixId = String(body.id ?? "");
    const mix = await prisma.mixDesign.findFirst({
      where: { id: mixId, companyId: user.companyId },
    });
    if (!mix) return jsonError("Mix design not found", 404);
    if (!canAccessPlant(user, mix.plantId)) return jsonError("Forbidden for this plant", 403);

    const approved = await prisma.$transaction(async (tx) => {
      await tx.mixDesign.updateMany({
        where: {
          companyId: user.companyId,
          plantId: mix.plantId,
          gradeId: mix.gradeId,
          status: "APPROVED",
        },
        data: { status: "SUPERSEDED" },
      });
      return tx.mixDesign.update({
        where: { id: mix.id },
        data: { status: "APPROVED", approvedById: user.id, approvedAt: new Date() },
      });
    });

    await writeAudit({
      companyId: user.companyId,
      actorUserId: user.id,
      actorLabel: user.name,
      action: "APPROVE_MIX_DESIGN",
      entityType: "MixDesign",
      entityId: mix.id,
      newValues: { status: "APPROVED", version: mix.version },
    });
    return jsonOk({ mixDesign: approved });
  }

  if (!canPerform(user, "MANAGE_MASTER_DATA")) {
    return jsonError("Forbidden: master data management requires Admin or Plant Manager role.", 403);
  }

  if (entity === "PLANT") {
    const { code, name, lat, lng, geofenceRadiusM, capacityM3PerHr, address } = body.data ?? {};
    if (!code || !name || lat == null || lng == null) {
      return jsonError("Plant code, name, lat and lng are required.");
    }
    const plant = await prisma.plant.create({
      data: {
        companyId: user.companyId,
        code: String(code).toUpperCase().trim(),
        name: String(name).trim(),
        lat: Number(lat),
        lng: Number(lng),
        geofenceRadiusM: Number(geofenceRadiusM ?? 150),
        capacityM3PerHr: Number(capacityM3PerHr ?? 60),
        address: String(address ?? ""),
      },
    });
    await writeAudit({
      companyId: user.companyId,
      actorUserId: user.id,
      actorLabel: user.name,
      action: "CREATE_PLANT",
      entityType: "Plant",
      entityId: plant.id,
      newValues: plant,
    });
    return jsonOk({ plant }, 201);
  }

  if (entity === "CUSTOMER") {
    const { name, gstin, phone } = body.data ?? {};
    if (!name || !phone) return jsonError("Customer name and phone are required.");
    const customer = await prisma.customer.create({
      data: {
        companyId: user.companyId,
        name: String(name).trim(),
        gstin: gstin ? String(gstin).trim() : null,
        phone: String(phone).trim(),
      },
    });
    return jsonOk({ customer }, 201);
  }

  if (entity === "SITE") {
    const { customerId, name, address, lat, lng, geofenceRadiusM, accessNotes, defaultTravelMin, contactName, contactMobile } =
      body.data ?? {};
    if (!customerId || !name || lat == null || lng == null || Number.isNaN(Number(lat)) || Number.isNaN(Number(lng))) {
      return jsonError("FR-SET-02: Site cannot be saved without customer, name, and map location (lat/lng).");
    }
    const site = await prisma.site.create({
      data: {
        companyId: user.companyId,
        customerId: String(customerId),
        name: String(name).trim(),
        address: String(address ?? ""),
        lat: Number(lat),
        lng: Number(lng),
        geofenceRadiusM: geofenceRadiusM ? Number(geofenceRadiusM) : null,
        accessNotes: accessNotes ? String(accessNotes) : null,
        defaultTravelMin: Number(defaultTravelMin ?? 25),
        contacts:
          contactName && contactMobile
            ? {
                create: {
                  companyId: user.companyId,
                  name: String(contactName),
                  mobile: String(contactMobile),
                  receivesWhatsapp: true,
                },
              }
            : undefined,
      },
      include: { contacts: true },
    });
    return jsonOk({ site }, 201);
  }

  if (entity === "GRADE") {
    const { code, description, materialCostPerM3, shelfLifeMin, amberMin, redMin } = body.data ?? {};
    if (!code || !description) return jsonError("Grade code and description are required.");
    let sl: number | null = null;
    let amb: number | null = null;
    let rd: number | null = null;
    if (shelfLifeMin != null && shelfLifeMin !== "") {
      const check = normalizeAndValidateShelfLife({
        shelfLifeMin: Number(shelfLifeMin),
        amberMin: amberMin != null && amberMin !== "" ? Number(amberMin) : null,
        redMin: redMin != null && redMin !== "" ? Number(redMin) : null,
      });
      if (!check.ok) return jsonError(check.error);
      sl = check.shelfLifeMin;
      amb = check.amberMin;
      rd = check.redMin;
    }
    const grade = await prisma.grade.create({
      data: {
        companyId: user.companyId,
        code: String(code).toUpperCase().trim(),
        description: String(description).trim(),
        materialCostPerM3: Number(materialCostPerM3 ?? 0),
        shelfLifeMin: sl,
        amberMin: amb,
        redMin: rd,
      },
    });
    return jsonOk({ grade }, 201);
  }

  if (entity === "MIX_DESIGN") {
    const { plantId, gradeId, lines } = body.data ?? {};
    if (!plantId || !gradeId || !Array.isArray(lines) || lines.length === 0) {
      return jsonError("plantId, gradeId, and material lines are required.");
    }
    if (!canAccessPlant(user, String(plantId))) return jsonError("Forbidden for this plant", 403);
    const latest = await prisma.mixDesign.findFirst({
      where: { companyId: user.companyId, plantId: String(plantId), gradeId: String(gradeId) },
      orderBy: { version: "desc" },
    });
    const mixDesign = await prisma.mixDesign.create({
      data: {
        companyId: user.companyId,
        plantId: String(plantId),
        gradeId: String(gradeId),
        version: (latest?.version ?? 0) + 1,
        status: "DRAFT",
        lines: {
          create: lines.map((l: { materialId: string; qtyPerM3: number }) => ({
            materialId: String(l.materialId),
            qtyPerM3: Number(l.qtyPerM3),
          })),
        },
      },
      include: { lines: true },
    });
    return jsonOk({ mixDesign }, 201);
  }

  if (entity === "VEHICLE") {
    const { type, registration, capacityM3, homePlantId, status } = body.data ?? {};
    if (!type || !registration || !homePlantId) {
      return jsonError("Vehicle type, registration, and homePlantId are required.");
    }
    const vehicle = await prisma.vehicle.create({
      data: {
        companyId: user.companyId,
        type,
        registration: String(registration).toUpperCase().trim(),
        capacityM3: type === "TRANSIT_MIXER" ? Number(capacityM3 ?? 7) : null,
        homePlantId: String(homePlantId),
        status: status ?? "AVAILABLE",
      },
    });
    return jsonOk({ vehicle }, 201);
  }

  if (entity === "USER") {
    const { name, mobile, language, roles, plantIds } = body.data ?? {};
    if (!name || !mobile || !Array.isArray(roles) || roles.length === 0) {
      return jsonError("User name, mobile, and at least one role are required.");
    }
    const created = await prisma.user.create({
      data: {
        companyId: user.companyId,
        name: String(name).trim(),
        mobile: String(mobile).replace(/\D/g, "").slice(-10),
        language: language ?? "EN",
        roles,
        userPlants: Array.isArray(plantIds)
          ? { create: plantIds.map((pid: string) => ({ plantId: pid })) }
          : undefined,
      },
    });
    return jsonOk({ user: created }, 201);
  }

  if (entity === "DEACTIVATE") {
    const { target, id, isActive } = body.data ?? {};
    const active = Boolean(isActive);
    if (target === "VEHICLE") {
      await prisma.vehicle.updateMany({
        where: { id: String(id), companyId: user.companyId },
        data: { isActive: active, status: active ? "AVAILABLE" : "INACTIVE" },
      });
    } else if (target === "CUSTOMER") {
      await prisma.customer.updateMany({
        where: { id: String(id), companyId: user.companyId },
        data: { isActive: active },
      });
    } else if (target === "SITE") {
      await prisma.site.updateMany({
        where: { id: String(id), companyId: user.companyId },
        data: { isActive: active },
      });
    } else if (target === "USER") {
      await prisma.user.updateMany({
        where: { id: String(id), companyId: user.companyId },
        data: { isActive: active },
      });
    }
    return jsonOk({ updated: true });
  }

  return jsonError(`Unsupported master data entity: ${entity}`);
}
