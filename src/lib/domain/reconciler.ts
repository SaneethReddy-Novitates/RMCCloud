import { prisma } from "@/lib/db";
import { computeConcreteAge, ACTIVE_CLOCK_LOAD_STATUSES } from "./lifecycles";
import { evaluateAtRisk } from "./shelf-life";
import { parseCompanySettings, resolvePlantSettings } from "./settings";
import { evaluateStageSla, SLA_STAGE_KEYS } from "./sla";
import { evaluateStockShortage } from "./stock";
import { dispatchEventNotifications } from "@/lib/notifications/service";

function formatTimeIST(date: Date, timeZone = "Asia/Kolkata"): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function todayDateKey(timeZone = "Asia/Kolkata"): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return parts;
}

function tomorrowDateKey(timeZone = "Asia/Kolkata"): string {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(tomorrow);
}

/**
 * Idempotent reconciler for a company:
 * 1. Updates ageState & fires one-time AMBER / RED / EXPIRED alerts (FR-SLF-02)
 * 2. Evaluates predicted pour end & AT_RISK alerts (FR-SLF-03, Rule 10.1)
 * 3. Evaluates Site-Ready Escalation L1 & L2 (FR-NTF-08)
 * 4. Evaluates SMS fallback for undelivered critical pushes (FR-NTF-03)
 */
export async function reconcileCompanyState(companyId: string, force = false) {
  const company = await prisma.company.findUnique({ where: { id: companyId } });
  if (!company) return;

  const now = new Date();
  if (!force && company.lastReconciledAt && now.getTime() - company.lastReconciledAt.getTime() < 15000) {
    return;
  }

  await prisma.company.update({
    where: { id: companyId },
    data: { lastReconciledAt: now },
  });

  const companySettings = parseCompanySettings(company.settings);

  // 1 & 2. Reconcile all active-clock loads
  const activeLoads = await prisma.load.findMany({
    where: {
      companyId,
      status: { in: ACTIVE_CLOCK_LOAD_STATUSES },
      batchTime: { not: null },
    },
    include: {
      order: {
        include: {
          plant: true,
          site: true,
        },
      },
    },
    orderBy: [{ orderId: "asc" }, { sequenceNo: "asc" }],
  });

  // Track previous load at site predicted pour end per order
  const prevPourEndByOrder = new Map<string, Date>();

  for (const load of activeLoads) {
    const plantSettings = resolvePlantSettings(company.settings, load.order.plant.settingOverrides);
    const shelfLife = load.effectiveShelfLifeMin ?? plantSettings.shelfLifeMin;
    const amber = load.effectiveAmberMin ?? plantSettings.amberThresholdMin;
    const red = load.effectiveRedMin ?? plantSettings.redThresholdMin;

    const { ageMin, ageState } = computeConcreteAge({
      batchTime: load.batchTime,
      effectiveAmberMin: amber,
      effectiveRedMin: red,
      effectiveShelfLifeMin: shelfLife,
      ageFrozenAt: load.ageFrozenAt,
      now,
    });

    const risk = evaluateAtRisk({
      status: load.status,
      siteStatus: load.order.siteStatus,
      batchTime: load.batchTime,
      effectiveShelfLifeMin: shelfLife,
      safetyMarginMin: companySettings.atRiskSafetyMarginMin,
      batchToDepartureMin: plantSettings.batchToDepartureMin,
      travelTimeMin: load.order.travelTimeMin,
      liveEtaMin: load.liveEtaMin,
      loadQtyM3: load.batchedQtyM3 ?? load.plannedQtyM3,
      pourRateM3PerHr: load.order.pourRateM3PerHr,
      previousLoadAtSitePredictedPourEnd: prevPourEndByOrder.get(load.orderId) ?? null,
      now,
    });

    if (
      (load.status === "AT_SITE" || load.status === "POURING") &&
      risk.predictedPourEndAt
    ) {
      prevPourEndByOrder.set(load.orderId, risk.predictedPourEndAt);
    }

    const updateData: Record<string, unknown> = {
      ageState,
      isAtRisk: risk.isAtRisk,
      predictedArrivalAt: risk.predictedArrivalAt,
      predictedPourEndAt: risk.predictedPourEndAt,
    };

    const expiryTime = load.batchTime
      ? formatTimeIST(new Date(load.batchTime.getTime() + shelfLife * 60000), company.timeZone)
      : "";

    if (ageState === "AMBER" && !load.amberNotifiedAt) {
      updateData.amberNotifiedAt = now;
      await dispatchEventNotifications({
        companyId,
        plantId: load.order.plantId,
        eventType: "LOAD_AMBER",
        orderId: load.orderId,
        loadId: load.id,
        driverId: load.driverId,
        fieldOfficerId: load.order.fieldOfficerId,
        vars: { loadNo: load.loadNo, site: load.order.site.name, age: ageMin },
        dedupePrefix: `amber:${load.id}:${shelfLife}`,
      });
    }

    if (ageState === "RED" && !load.redNotifiedAt) {
      updateData.redNotifiedAt = now;
      await dispatchEventNotifications({
        companyId,
        plantId: load.order.plantId,
        eventType: "LOAD_RED",
        orderId: load.orderId,
        loadId: load.id,
        driverId: load.driverId,
        fieldOfficerId: load.order.fieldOfficerId,
        vars: { loadNo: load.loadNo, site: load.order.site.name, age: ageMin, expiryTime },
        dedupePrefix: `red:${load.id}:${shelfLife}`,
      });
    }

    if (ageState === "EXPIRED" && !load.expiredNotifiedAt) {
      updateData.expiredNotifiedAt = now;
      await dispatchEventNotifications({
        companyId,
        plantId: load.order.plantId,
        eventType: "LOAD_EXPIRED",
        orderId: load.orderId,
        loadId: load.id,
        driverId: load.driverId,
        fieldOfficerId: load.order.fieldOfficerId,
        vars: { loadNo: load.loadNo, site: load.order.site.name, age: ageMin },
        dedupePrefix: `expired:${load.id}:${shelfLife}`,
      });
    }

    if (risk.isAtRisk && !load.atRiskNotifiedAt) {
      updateData.atRiskNotifiedAt = now;
      await dispatchEventNotifications({
        companyId,
        plantId: load.order.plantId,
        eventType: "LOAD_AT_RISK",
        orderId: load.orderId,
        loadId: load.id,
        driverId: load.driverId,
        fieldOfficerId: load.order.fieldOfficerId,
        vars: { loadNo: load.loadNo, site: load.order.site.name },
        dedupePrefix: `atrisk:${load.id}`,
      });
    } else if (!risk.isAtRisk && load.atRiskNotifiedAt) {
      updateData.atRiskNotifiedAt = null;
    }

    await prisma.load.update({
      where: { id: load.id },
      data: updateData,
    });
  }

  // 3. Site-Ready Escalation (FR-NTF-08)
  const pendingSiteOrders = await prisma.order.findMany({
    where: {
      companyId,
      status: { in: ["SCHEDULED", "IN_PROGRESS"] },
      siteStatus: "UNKNOWN",
    },
    include: { site: true },
  });

  for (const ord of pendingSiteOrders) {
    const l1At = new Date(
      ord.pourStartAt.getTime() - companySettings.siteReadyReminderLeadMin * 60000
    );
    const l2At = new Date(l1At.getTime() + 10 * 60000);
    const pourTime = formatTimeIST(ord.pourStartAt, company.timeZone);

    if (now >= l1At && !ord.escalationL1SentAt) {
      await prisma.order.update({
        where: { id: ord.id },
        data: { escalationL1SentAt: now },
      });
      await dispatchEventNotifications({
        companyId,
        plantId: ord.plantId,
        eventType: "SITE_READY_ESCALATION",
        orderId: ord.id,
        fieldOfficerId: ord.fieldOfficerId,
        overrideRoles: ["FIELD_OFFICER", "DISPATCHER"],
        overrideChannels: ["PUSH", "SMS", "IN_APP"],
        vars: { site: ord.site.name, orderNo: ord.orderNo, pourTime },
        dedupePrefix: `esc-l1:${ord.id}`,
      });
    }

    if (now >= l2At && !ord.escalationL2SentAt) {
      await prisma.order.update({
        where: { id: ord.id },
        data: { escalationL2SentAt: now },
      });
      await dispatchEventNotifications({
        companyId,
        plantId: ord.plantId,
        eventType: "SITE_READY_ESCALATION",
        orderId: ord.id,
        overrideRoles: ["PLANT_MANAGER"],
        overrideChannels: ["PUSH", "SMS", "IN_APP"],
        vars: { site: ord.site.name, orderNo: ord.orderNo, pourTime },
        dedupePrefix: `esc-l2:${ord.id}`,
      });
    }
  }

  // 3.5 Per-Stage SLA 2-Level Escalation (Level 1: Plant Officer & Field Officer, Level 2: MD)
  const slaLoads = await prisma.load.findMany({
    where: {
      companyId,
      status: { in: SLA_STAGE_KEYS },
    },
    include: {
      order: { include: { site: true, plant: true } },
      truckVehicle: { select: { registration: true } },
    },
  });

  for (const load of slaLoads) {
    const sla = evaluateStageSla({
      load,
      stageSlas: companySettings.stageSlas,
      stageSlaL2GraceMin: companySettings.stageSlaL2GraceMin,
      now,
    });
    if (!sla || sla.level === "OK") continue;

    const vars = {
      loadNo: load.loadNo,
      truck: load.truckVehicle?.registration ?? "TM",
      site: load.order.site.name,
      stageLabel: sla.stageLabel,
      elapsedMin: sla.elapsedMin,
      slaMin: sla.slaMin,
      overdueMin: sla.overdueMin,
    };

    // Level 1: Plant Officer (Plant Manager) & Field Officer
    await dispatchEventNotifications({
      companyId,
      plantId: load.order.plantId,
      eventType: "STAGE_SLA_ESCALATION_L1",
      orderId: load.orderId,
      loadId: load.id,
      fieldOfficerId: load.order.fieldOfficerId,
      overrideRoles: ["PLANT_MANAGER", "FIELD_OFFICER"],
      overrideChannels: ["PUSH", "SMS", "IN_APP"],
      vars,
      dedupePrefix: `sla-l1:${load.id}:${load.status}`,
    });

    // Level 2: MD
    if (sla.level === "LEVEL_2") {
      await dispatchEventNotifications({
        companyId,
        plantId: load.order.plantId,
        eventType: "STAGE_SLA_ESCALATION_L2",
        orderId: load.orderId,
        loadId: load.id,
        overrideRoles: ["MD"],
        overrideChannels: ["PUSH", "SMS", "IN_APP"],
        vars,
        dedupePrefix: `sla-l2:${load.id}:${load.status}`,
      });
    }
  }

  // 4. SMS fallback for undelivered critical pushes past smsFallbackDelaySec (FR-NTF-03)
  const fallbackCutoff = new Date(now.getTime() - companySettings.smsFallbackDelaySec * 1000);
  const undeliveredPushes = await prisma.notification.findMany({
    where: {
      companyId,
      channel: "PUSH",
      isCritical: true,
      deliveredAt: null,
      smsFallbackSent: false,
      createdAt: { lte: fallbackCutoff },
    },
  });

  for (const n of undeliveredPushes) {
    await prisma.notification.update({
      where: { id: n.id },
      data: { smsFallbackSent: true },
    });
    if (n.recipientPhone) {
      await prisma.notification.create({
        data: {
          companyId,
          eventType: n.eventType,
          recipientUserId: n.recipientUserId,
          recipientPhone: n.recipientPhone,
          recipientName: n.recipientName,
          channel: "SMS",
          language: n.language,
          title: n.title,
          body: `[SMS Fallback] ${n.body}`,
          status: "DELIVERED",
          attempts: 1,
          isCritical: true,
          sentAt: now,
          deliveredAt: now,
          orderId: n.orderId,
          loadId: n.loadId,
        },
      });
    }
  }
}

/**
 * FR-STK-06 & FR-STK-07: Calculate today + tomorrow material requirements and trigger shortage alerts.
 */
export async function checkPlantStockShortages(companyId: string, plantId: string) {
  const company = await prisma.company.findUnique({ where: { id: companyId } });
  const plant = await prisma.plant.findUnique({ where: { id: plantId } });
  if (!company || !plant) return;

  const today = todayDateKey(company.timeZone);
  const tomorrow = tomorrowDateKey(company.timeZone);

  const plantMaterials = await prisma.plantMaterial.findMany({
    where: { companyId, plantId },
    include: { material: true },
  });

  const approvedMixes = await prisma.mixDesign.findMany({
    where: { companyId, plantId, status: "APPROVED" },
    include: { lines: true },
  });
  const mixByGrade = new Map(approvedMixes.map((m) => [m.gradeId, m.lines]));

  // Today's remaining unbatched loads
  const todayLoads = await prisma.load.findMany({
    where: {
      companyId,
      status: { in: ["PLANNED", "QUEUED"] },
      order: { plantId, pourDate: today, status: { in: ["SCHEDULED", "IN_PROGRESS", "ON_HOLD"] } },
    },
    include: { order: { select: { gradeId: true } } },
  });

  // Tomorrow's scheduled orders
  const tomorrowOrders = await prisma.order.findMany({
    where: {
      companyId,
      plantId,
      pourDate: tomorrow,
      status: { in: ["SCHEDULED", "ON_HOLD"] },
    },
  });

  const todayReqByMat = new Map<string, number>();
  for (const l of todayLoads) {
    const lines = mixByGrade.get(l.order.gradeId) ?? [];
    for (const line of lines) {
      todayReqByMat.set(
        line.materialId,
        (todayReqByMat.get(line.materialId) ?? 0) + line.qtyPerM3 * l.plannedQtyM3
      );
    }
  }

  const tomorrowReqByMat = new Map<string, number>();
  for (const ord of tomorrowOrders) {
    const lines = mixByGrade.get(ord.gradeId) ?? [];
    for (const line of lines) {
      tomorrowReqByMat.set(
        line.materialId,
        (tomorrowReqByMat.get(line.materialId) ?? 0) + line.qtyPerM3 * ord.orderedQtyM3
      );
    }
  }

  for (const pm of plantMaterials) {
    const todayReq = todayReqByMat.get(pm.materialId) ?? 0;
    const tomorrowReq = tomorrowReqByMat.get(pm.materialId) ?? 0;

    const existingLog = await prisma.shortageAlertLog.findUnique({
      where: {
        plantId_materialId_dateKey: {
          plantId,
          materialId: pm.materialId,
          dateKey: today,
        },
      },
    });

    const evalRes = evaluateStockShortage({
      currentStock: pm.currentStockCache,
      todayRemainingReq: todayReq,
      tomorrowReq,
      safetyBufferQty: pm.safetyBufferQty,
      lastAlertedShortfall: existingLog?.lastShortfall ?? null,
    });

    if (evalRes.shouldAlert) {
      await prisma.shortageAlertLog.upsert({
        where: {
          plantId_materialId_dateKey: {
            plantId,
            materialId: pm.materialId,
            dateKey: today,
          },
        },
        update: { lastShortfall: evalRes.shortfall },
        create: {
          companyId,
          plantId,
          materialId: pm.materialId,
          dateKey: today,
          lastShortfall: evalRes.shortfall,
        },
      });

      await dispatchEventNotifications({
        companyId,
        plantId,
        eventType: "STOCK_SHORTAGE",
        vars: {
          material: pm.material.name,
          plant: plant.name,
          required: Math.round(todayReq + tomorrowReq),
          stock: Math.round(pm.currentStockCache),
          unit: pm.material.unit.toLowerCase(),
        },
      });
    }
  }
}
