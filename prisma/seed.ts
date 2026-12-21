import { PrismaClient, Role, NotificationChannel } from "@prisma/client";
import { DEFAULT_COMPANY_SETTINGS } from "../src/lib/domain/settings";
import { generateLoadPlan } from "../src/lib/domain/planning";
import crypto from "crypto";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

function todayDateKey(): string {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60000);
  return ist.toISOString().slice(0, 10);
}

function makePourStart(hoursFromNow: number): Date {
  return new Date(Date.now() + hoursFromNow * 60 * 60000);
}

export async function seedDatabase(reset = false) {
  if (reset) {
    await prisma.company.deleteMany({
      where: { code: { in: ["DECCAN", "APEX"] } },
    });
  }

  const existing = await prisma.company.findUnique({ where: { code: "DECCAN" } });
  if (existing && !reset) {
    console.log("Demo data already seeded (DECCAN). Skipping.");
    return;
  }

  const dateStr = todayDateKey();
  const yyMmDd = dateStr.replace(/-/g, "").slice(2);

  // =========================================================
  // COMPANY A: Deccan ReadyMix Pvt Ltd (Section 16.1 Demo)
  // =========================================================
  const companyA = await prisma.company.create({
    data: {
      name: "Deccan ReadyMix Pvt Ltd",
      code: "DECCAN",
      timeZone: "Asia/Kolkata",
      settings: DEFAULT_COMPANY_SETTINGS as object,
      baselines: {
        avgBatchToPourMin: 72,
        wastedLoadsPerMonth: 8,
        avgWaitingMin: 28,
        tripsPerTruckPerDay: 3.2,
      },
    },
  });

  const plantA = await prisma.plant.create({
    data: {
      companyId: companyA.id,
      code: "HYD1",
      name: "Kompally Batching Plant",
      lat: 17.537,
      lng: 78.484,
      geofenceRadiusM: 150,
      capacityM3PerHr: 60,
      address: "Plot 14, IDA Jeedimetla - Kompally, Hyderabad, TS",
    },
  });

  // Users for all 9 roles
  const userSpecs: {
    name: string;
    mobile: string;
    language: "EN" | "TE" | "HI";
    roles: Role[];
    assignPlant: boolean;
  }[] = [
    { name: "Saneeth Admin", mobile: "9000000001", language: "EN", roles: ["ADMIN"], assignPlant: true },
    { name: "Ramesh Dispatcher", mobile: "9000000002", language: "EN", roles: ["DISPATCHER"], assignPlant: true },
    { name: "Venkat Batcher", mobile: "9000000003", language: "TE", roles: ["BATCHING_OPERATOR"], assignPlant: true },
    { name: "Srinivas Driver 1", mobile: "9000000004", language: "TE", roles: ["DRIVER"], assignPlant: true },
    { name: "Mahesh Driver 2", mobile: "9000000005", language: "HI", roles: ["DRIVER"], assignPlant: true },
    { name: "Kiran Field Officer", mobile: "9000000006", language: "EN", roles: ["FIELD_OFFICER"], assignPlant: true },
    { name: "Prakash Field Officer 2", mobile: "9000000007", language: "TE", roles: ["FIELD_OFFICER"], assignPlant: true },
    { name: "Vikram Plant Mgr", mobile: "9000000008", language: "EN", roles: ["PLANT_MANAGER"], assignPlant: true },
    { name: "Suresh Stores", mobile: "9000000009", language: "HI", roles: ["PLANT_STORES"], assignPlant: true },
    { name: "Anita QC Engineer", mobile: "9000000010", language: "EN", roles: ["QC"], assignPlant: true },
    { name: "Rajesh MD", mobile: "9000000011", language: "EN", roles: ["MD"], assignPlant: false },
  ];

  const users: Record<string, { id: string; name: string }> = {};
  for (const u of userSpecs) {
    const created = await prisma.user.create({
      data: {
        companyId: companyA.id,
        name: u.name,
        mobile: u.mobile,
        language: u.language,
        roles: u.roles,
        userPlants: u.assignPlant ? { create: { plantId: plantA.id } } : undefined,
      },
    });
    users[u.mobile] = { id: created.id, name: created.name };
  }

  // Materials & Plant Stock
  const matSpecs = [
    { code: "CEM-OPC53", name: "OPC 53 Cement", unit: "KG" as const, category: "Cement", loc: "Silo 1", buffer: 5000, opening: 28000 },
    { code: "SAND-M", name: "Manufactured Sand", unit: "KG" as const, category: "Fine Aggregate", loc: "Bin A", buffer: 15000, opening: 85000 },
    { code: "AGG-20", name: "20mm Crushed Aggregate", unit: "KG" as const, category: "Coarse Aggregate", loc: "Bin B", buffer: 15000, opening: 90000 },
    { code: "AGG-12", name: "12mm Crushed Aggregate", unit: "KG" as const, category: "Coarse Aggregate", loc: "Bin C", buffer: 10000, opening: 60000 },
    { code: "ADM-SP", name: "Superplasticizer Admixture", unit: "LITRE" as const, category: "Admixture", loc: "Tank 1", buffer: 100, opening: 650 },
  ];

  const mats: Record<string, string> = {};
  for (const m of matSpecs) {
    const mat = await prisma.material.create({
      data: { companyId: companyA.id, code: m.code, name: m.name, unit: m.unit, category: m.category },
    });
    mats[m.code] = mat.id;
    await prisma.plantMaterial.create({
      data: {
        companyId: companyA.id,
        plantId: plantA.id,
        materialId: mat.id,
        storageLocation: m.loc,
        safetyBufferQty: m.buffer,
        currentStockCache: m.opening,
      },
    });
    await prisma.stockMovement.create({
      data: {
        companyId: companyA.id,
        plantId: plantA.id,
        materialId: mat.id,
        qtyDelta: m.opening,
        type: "OPENING",
        referenceType: "GO_LIVE",
        notes: "Initial opening stock",
        createdById: users["9000000001"].id,
      },
    });
  }

  // Grades & Approved Mix Designs
  const gradeSpecs = [
    {
      code: "M20",
      desc: "M20 Nominal / Residential Grade",
      cost: 3600,
      mix: { "CEM-OPC53": 300, "SAND-M": 720, "AGG-20": 680, "AGG-12": 420, "ADM-SP": 2.4 },
    },
    {
      code: "M25",
      desc: "M25 Structural Slab & Column Grade",
      cost: 4000,
      mix: { "CEM-OPC53": 340, "SAND-M": 690, "AGG-20": 660, "AGG-12": 440, "ADM-SP": 3.0 },
    },
    {
      code: "M30",
      desc: "M30 High-Rise Pumped Grade",
      cost: 4500,
      mix: { "CEM-OPC53": 380, "SAND-M": 660, "AGG-20": 650, "AGG-12": 450, "ADM-SP": 3.5 },
    },
  ];

  const grades: Record<string, string> = {};
  for (const g of gradeSpecs) {
    const grade = await prisma.grade.create({
      data: {
        companyId: companyA.id,
        code: g.code,
        description: g.desc,
        materialCostPerM3: g.cost,
      },
    });
    grades[g.code] = grade.id;

    await prisma.mixDesign.create({
      data: {
        companyId: companyA.id,
        plantId: plantA.id,
        gradeId: grade.id,
        version: 1,
        status: "APPROVED",
        approvedById: users["9000000010"].id,
        approvedAt: new Date(),
        lines: {
          create: Object.entries(g.mix).map(([matCode, qtyPerM3]) => ({
            materialId: mats[matCode],
            qtyPerM3,
          })),
        },
      },
    });
  }

  // Vehicles: 4 x 7m3 Transit Mixers + 1 Pump
  const trucks: { id: string; reg: string }[] = [];
  for (let i = 1; i <= 4; i++) {
    const v = await prisma.vehicle.create({
      data: {
        companyId: companyA.id,
        type: "TRANSIT_MIXER",
        registration: `TS09UA100${i}`,
        capacityM3: 7,
        homePlantId: plantA.id,
        status: "AVAILABLE",
      },
    });
    trucks.push({ id: v.id, reg: v.registration });
  }
  const pump1 = await prisma.vehicle.create({
    data: {
      companyId: companyA.id,
      type: "PUMP",
      registration: "TS09P001",
      homePlantId: plantA.id,
      status: "AVAILABLE",
    },
  });

  // Driver assignments for today
  await prisma.driverAssignment.createMany({
    data: [
      { companyId: companyA.id, driverId: users["9000000004"].id, vehicleId: trucks[0].id, shiftDate: dateStr, shiftName: "DAY" },
      { companyId: companyA.id, driverId: users["9000000005"].id, vehicleId: trucks[1].id, shiftDate: dateStr, shiftName: "DAY" },
    ],
  });

  // 3 Customers & 5 Sites (S1-S5 around Hyderabad)
  const cust1 = await prisma.customer.create({
    data: { companyId: companyA.id, name: "Prestige Infra Projects", gstin: "36AABCP1234F1Z5", phone: "9848011111" },
  });
  const cust2 = await prisma.customer.create({
    data: { companyId: companyA.id, name: "MyHome Constructions", gstin: "36AABCM5678G1Z2", phone: "9848022222" },
  });
  const cust3 = await prisma.customer.create({
    data: { companyId: companyA.id, name: "Aparna Builders", gstin: "36AABCA9012H1Z8", phone: "9848033333" },
  });

  const siteSpecs = [
    { key: "S1", cust: cust1.id, name: "S1 - Prestige High Fields (Kukatpally)", addr: "KPHB Phase 6, Hyderabad", lat: 17.484, lng: 78.399, travel: 20, contact: "Arjun Rao", mobile: "9848100001" },
    { key: "S2", cust: cust2.id, name: "S2 - MyHome Avatar (Bachupally)", addr: "Bachupally Main Rd, Hyderabad", lat: 17.545, lng: 78.385, travel: 18, contact: "Deepak Verma", mobile: "9848100002" },
    { key: "S3", cust: cust2.id, name: "S3 - MyHome Bhooja (Hitech City)", addr: "Raidurg, Hitech City, Hyderabad", lat: 17.435, lng: 78.377, travel: 45, contact: "Karthik Nair", mobile: "9848100003" },
    { key: "S4", cust: cust3.id, name: "S4 - Aparna Sarovar (Nallagandla)", addr: "Nallagandla, Hyderabad", lat: 17.469, lng: 78.312, travel: 35, contact: "Sandeep Reddy", mobile: "9848100004" },
    { key: "S5", cust: cust1.id, name: "S5 - Prestige Ivy League (Shamshabad)", addr: "ORR Exit 14, Shamshabad", lat: 17.254, lng: 78.429, travel: 95, contact: "Mohan Krishna", mobile: "9848100005" },
  ];

  const sites: Record<string, string> = {};
  for (const s of siteSpecs) {
    const site = await prisma.site.create({
      data: {
        companyId: companyA.id,
        customerId: s.cust,
        name: s.name,
        address: s.addr,
        lat: s.lat,
        lng: s.lng,
        geofenceRadiusM: 120,
        defaultTravelMin: s.travel,
        accessNotes: "Enter via Gate 2, security check required",
      },
    });
    sites[s.key] = site.id;
    await prisma.siteContact.create({
      data: {
        companyId: companyA.id,
        siteId: site.id,
        name: s.contact,
        mobile: s.mobile,
        role: "Site Engineer",
        receivesWhatsapp: true,
      },
    });
  }

  // Default 18 Notification Rules (Section 12.1)
  const defaultRules: {
    eventType: string;
    recipientRoles: Role[];
    includeSiteContacts: boolean;
    channels: NotificationChannel[];
  }[] = [
    { eventType: "ORDER_CHANGED", recipientRoles: ["FIELD_OFFICER", "BATCHING_OPERATOR"], includeSiteContacts: true, channels: ["PUSH", "WHATSAPP", "IN_APP"] },
    { eventType: "SITE_READY", recipientRoles: ["BATCHING_OPERATOR", "DISPATCHER"], includeSiteContacts: false, channels: ["PUSH", "IN_APP"] },
    { eventType: "SITE_HOLD", recipientRoles: ["BATCHING_OPERATOR", "DISPATCHER", "DRIVER"], includeSiteContacts: false, channels: ["PUSH", "IN_APP"] },
    { eventType: "LOAD_BATCHED", recipientRoles: ["DRIVER", "FIELD_OFFICER", "DISPATCHER"], includeSiteContacts: true, channels: ["PUSH", "WHATSAPP", "IN_APP"] },
    { eventType: "LEFT_PLANT", recipientRoles: ["FIELD_OFFICER", "DISPATCHER", "PLANT_MANAGER"], includeSiteContacts: true, channels: ["PUSH", "WHATSAPP", "IN_APP"] },
    { eventType: "ETA_SLIPPING", recipientRoles: ["DISPATCHER", "FIELD_OFFICER"], includeSiteContacts: false, channels: ["PUSH", "IN_APP"] },
    { eventType: "REACHED_SITE", recipientRoles: ["FIELD_OFFICER", "DISPATCHER", "PLANT_MANAGER"], includeSiteContacts: false, channels: ["PUSH", "IN_APP"] },
    { eventType: "POUR_STAGE", recipientRoles: ["FIELD_OFFICER", "DISPATCHER", "PLANT_MANAGER", "BATCHING_OPERATOR"], includeSiteContacts: false, channels: ["PUSH", "IN_APP"] },
    { eventType: "BACK_AT_PLANT", recipientRoles: ["DISPATCHER", "BATCHING_OPERATOR", "PLANT_MANAGER"], includeSiteContacts: false, channels: ["PUSH", "IN_APP"] },
    { eventType: "LOAD_AMBER", recipientRoles: ["DRIVER", "FIELD_OFFICER", "DISPATCHER"], includeSiteContacts: false, channels: ["PUSH", "IN_APP"] },
    { eventType: "LOAD_RED", recipientRoles: ["DRIVER", "FIELD_OFFICER", "DISPATCHER", "PLANT_MANAGER"], includeSiteContacts: false, channels: ["PUSH", "SMS", "IN_APP"] },
    { eventType: "LOAD_AT_RISK", recipientRoles: ["DRIVER", "FIELD_OFFICER", "DISPATCHER", "PLANT_MANAGER"], includeSiteContacts: false, channels: ["PUSH", "SMS", "IN_APP"] },
    { eventType: "LOAD_EXPIRED", recipientRoles: ["DISPATCHER", "PLANT_MANAGER", "FIELD_OFFICER"], includeSiteContacts: false, channels: ["PUSH", "SMS", "IN_APP"] },
    { eventType: "LOAD_DIVERTED", recipientRoles: ["DRIVER", "FIELD_OFFICER"], includeSiteContacts: true, channels: ["PUSH", "WHATSAPP", "IN_APP"] },
    { eventType: "LOAD_REJECTED", recipientRoles: ["PLANT_MANAGER", "DISPATCHER", "QC"], includeSiteContacts: false, channels: ["PUSH", "EMAIL", "IN_APP"] },
    { eventType: "EPOD_CAPTURED", recipientRoles: ["DISPATCHER", "FIELD_OFFICER", "PLANT_MANAGER"], includeSiteContacts: true, channels: ["PUSH", "WHATSAPP", "IN_APP"] },
    { eventType: "STOCK_SHORTAGE", recipientRoles: ["PLANT_MANAGER", "PLANT_STORES"], includeSiteContacts: false, channels: ["PUSH", "EMAIL", "IN_APP"] },
    { eventType: "STOCK_VARIANCE", recipientRoles: ["PLANT_MANAGER", "MD"], includeSiteContacts: false, channels: ["EMAIL", "IN_APP"] },
    { eventType: "SITE_READY_ESCALATION", recipientRoles: ["FIELD_OFFICER", "DISPATCHER", "PLANT_MANAGER"], includeSiteContacts: false, channels: ["PUSH", "SMS", "IN_APP"] },
    { eventType: "STAGE_SLA_ESCALATION_L1", recipientRoles: ["PLANT_MANAGER", "FIELD_OFFICER"], includeSiteContacts: false, channels: ["PUSH", "SMS", "IN_APP"] },
    { eventType: "STAGE_SLA_ESCALATION_L2", recipientRoles: ["MD"], includeSiteContacts: false, channels: ["PUSH", "SMS", "IN_APP"] },
  ];

  await prisma.notificationRule.createMany({
    data: defaultRules.map((r) => ({
      companyId: companyA.id,
      plantId: null,
      ...r,
    })),
  });

  // Seed DailySequence & 2 active orders for immediate live demo
  await prisma.dailySequence.create({
    data: { companyId: companyA.id, plantId: plantA.id, dateKey: yyMmDd, lastSeq: 2 },
  });

  // Order 1: 60 m3 M25 at S1 (9 loads, Site Ready, Load 1 batched & In Transit, Load 2 Queued)
  const order1No = `HYD1-${yyMmDd}-001`;
  const pourStart1 = makePourStart(0.5);
  const order1 = await prisma.order.create({
    data: {
      companyId: companyA.id,
      orderNo: order1No,
      plantId: plantA.id,
      customerId: cust1.id,
      siteId: sites["S1"],
      gradeId: grades["M25"],
      orderedQtyM3: 60,
      pourDate: dateStr,
      pourStartAt: pourStart1,
      pourRateM3PerHr: 21,
      travelTimeMin: 20,
      pumpRequired: true,
      pumpVehicleId: pump1.id,
      fieldOfficerId: users["9000000006"].id,
      structure: "Tower B 4th Floor Slab",
      instructions: "Maintain 100mm slump",
      status: "IN_PROGRESS",
      siteStatus: "READY",
      siteReadyChecks: { pumpReady: true, accessClear: true, labourPresent: true },
      siteStatusUpdatedById: users["9000000006"].id,
      siteStatusUpdatedByName: users["9000000006"].name,
      siteStatusUpdatedAt: new Date(Date.now() - 40 * 60000),
      feasibilityStatus: "FEASIBLE",
      feasibilityNeededMin: 52,
      buildRmcRef: "BRMC-2026-4410",
    },
  });

  const plan1 = generateLoadPlan({
    orderedQtyM3: 60,
    defaultTruckCapacityM3: 7,
    pourStartAt: pourStart1,
    pourRateM3PerHr: 21,
    travelTimeMin: 20,
    batchToDepartureMin: 7,
  });

  const otpHash = await bcrypt.hash("4829", 6);
  const batchTime1 = new Date(Date.now() - 32 * 60000);
  const leftPlant1 = new Date(Date.now() - 25 * 60000);

  for (const p of plan1) {
    const loadNo = `${order1No}-${String(p.sequenceNo).padStart(2, "0")}`;
    const isLoad1 = p.sequenceNo === 1;
    const isLoad2 = p.sequenceNo === 2;

    const load = await prisma.load.create({
      data: {
        companyId: companyA.id,
        orderId: order1.id,
        loadNo,
        sequenceNo: p.sequenceNo,
        plannedQtyM3: p.plannedQtyM3,
        batchedQtyM3: isLoad1 ? p.plannedQtyM3 : null,
        truckVehicleId: isLoad1 ? trucks[0].id : isLoad2 ? trucks[1].id : trucks[p.sequenceNo % 4].id,
        driverId: isLoad1 ? users["9000000004"].id : users["9000000005"].id,
        plannedBatchAt: p.plannedBatchAt,
        recommendedBatchAt: p.plannedBatchAt,
        status: isLoad1 ? "IN_TRANSIT" : isLoad2 ? "QUEUED" : "PLANNED",
        batchTime: isLoad1 ? batchTime1 : null,
        leftPlantAt: isLoad1 ? leftPlant1 : null,
        effectiveShelfLifeMin: isLoad1 ? 120 : null,
        effectiveAmberMin: isLoad1 ? 90 : null,
        effectiveRedMin: isLoad1 ? 105 : null,
        ageState: "GREEN",
        liveEtaMin: isLoad1 ? 11 : null,
        deliveryOtpHash: isLoad1 ? otpHash : null,
        deliveryOtpPlain: isLoad1 ? "4829" : null,
        lastLat: isLoad1 ? 17.5105 : null,
        lastLng: isLoad1 ? 78.4415 : null,
        lastLocationAt: isLoad1 ? new Date() : null,
      },
    });

    if (isLoad1) {
      await prisma.loadEvent.createMany({
        data: [
          {
            companyId: companyA.id,
            loadId: load.id,
            eventType: "BATCHED",
            occurredAt: batchTime1,
            source: "TAP",
            actorUserId: users["9000000003"].id,
            actorName: users["9000000003"].name,
          },
          {
            companyId: companyA.id,
            loadId: load.id,
            eventType: "LEFT_PLANT",
            occurredAt: leftPlant1,
            source: "AUTOMATIC",
            lat: 17.535,
            lng: 78.481,
          },
        ],
      });
    }
  }

  // Order 2: 28 m3 M25 at S2 (Site Ready — serves as live diversion target for S1!)
  const order2No = `HYD1-${yyMmDd}-002`;
  const pourStart2 = makePourStart(1.0);
  const order2 = await prisma.order.create({
    data: {
      companyId: companyA.id,
      orderNo: order2No,
      plantId: plantA.id,
      customerId: cust2.id,
      siteId: sites["S2"],
      gradeId: grades["M25"],
      orderedQtyM3: 28,
      pourDate: dateStr,
      pourStartAt: pourStart2,
      pourRateM3PerHr: 28,
      travelTimeMin: 18,
      pumpRequired: false,
      fieldOfficerId: users["9000000007"].id,
      structure: "Podium Footing",
      status: "SCHEDULED",
      siteStatus: "READY",
      siteReadyChecks: { pumpReady: true, accessClear: true, labourPresent: true },
      siteStatusUpdatedById: users["9000000007"].id,
      siteStatusUpdatedByName: users["9000000007"].name,
      siteStatusUpdatedAt: new Date(Date.now() - 20 * 60000),
      feasibilityStatus: "FEASIBLE",
      feasibilityNeededMin: 45,
      buildRmcRef: "BRMC-2026-4411",
    },
  });

  const plan2 = generateLoadPlan({
    orderedQtyM3: 28,
    defaultTruckCapacityM3: 7,
    pourStartAt: pourStart2,
    pourRateM3PerHr: 28,
    travelTimeMin: 18,
    batchToDepartureMin: 7,
  });

  for (const p of plan2) {
    await prisma.load.create({
      data: {
        companyId: companyA.id,
        orderId: order2.id,
        loadNo: `${order2No}-${String(p.sequenceNo).padStart(2, "0")}`,
        sequenceNo: p.sequenceNo,
        plannedQtyM3: p.plannedQtyM3,
        truckVehicleId: p.sequenceNo === 1 ? trucks[2].id : trucks[3].id,
        driverId: users["9000000005"].id,
        plannedBatchAt: p.plannedBatchAt,
        recommendedBatchAt: p.plannedBatchAt,
        status: p.sequenceNo === 1 ? "QUEUED" : "PLANNED",
      },
    });
  }

  // Create Public Customer Tokens for Order 1 & Order 2
  const endOfDay = new Date(`${dateStr}T23:59:59+05:30`);
  for (const ord of [order1, order2]) {
    await prisma.siteToken.createMany({
      data: [
        {
          companyId: companyA.id,
          orderId: ord.id,
          purpose: "SITE_READY",
          token: crypto.randomBytes(16).toString("hex"),
          expiresAt: endOfDay,
        },
        {
          companyId: companyA.id,
          orderId: ord.id,
          purpose: "TRACK_TRUCK",
          token: crypto.randomBytes(16).toString("hex"),
          expiresAt: endOfDay,
        },
      ],
    });
  }

  // =========================================================
  // COMPANY B: Apex Concrete Ltd (AC-29 Multi-Tenant Check)
  // =========================================================
  const companyB = await prisma.company.create({
    data: {
      name: "Apex Concrete Ltd",
      code: "APEX",
      timeZone: "Asia/Kolkata",
      settings: DEFAULT_COMPANY_SETTINGS as object,
    },
  });

  const plantB = await prisma.plant.create({
    data: {
      companyId: companyB.id,
      code: "BLR1",
      name: "Whitefield Plant",
      lat: 12.9698,
      lng: 77.75,
      geofenceRadiusM: 150,
      capacityM3PerHr: 50,
      address: "Whitefield Industrial Area, Bengaluru",
    },
  });

  const adminB = await prisma.user.create({
    data: {
      companyId: companyB.id,
      name: "Nikhil Apex Admin",
      mobile: "9888888881",
      language: "EN",
      roles: ["ADMIN", "DISPATCHER"],
      userPlants: { create: { plantId: plantB.id } },
    },
  });

  const custB = await prisma.customer.create({
    data: { companyId: companyB.id, name: "Brigade Enterprises", phone: "9845099999" },
  });
  const siteB = await prisma.site.create({
    data: {
      companyId: companyB.id,
      customerId: custB.id,
      name: "Brigade Tech Gardens",
      address: "Brookefield, Bengaluru",
      lat: 12.962,
      lng: 77.713,
      defaultTravelMin: 25,
    },
  });
  const gradeB = await prisma.grade.create({
    data: { companyId: companyB.id, code: "M25", description: "M25 Standard", materialCostPerM3: 4100 },
  });
  await prisma.order.create({
    data: {
      companyId: companyB.id,
      orderNo: `BLR1-${yyMmDd}-001`,
      plantId: plantB.id,
      customerId: custB.id,
      siteId: siteB.id,
      gradeId: gradeB.id,
      orderedQtyM3: 21,
      pourDate: dateStr,
      pourStartAt: makePourStart(2),
      pourRateM3PerHr: 21,
      fieldOfficerId: adminB.id,
      status: "SCHEDULED",
      siteStatus: "UNKNOWN",
      feasibilityStatus: "FEASIBLE",
      feasibilityNeededMin: 57,
    },
  });

  console.log("Seeded RMC Cloud demo companies (Deccan ReadyMix & Apex Concrete).");
}

if (require.main === module) {
  seedDatabase(false)
    .then(() => prisma.$disconnect())
    .catch((err) => {
      console.error(err);
      prisma.$disconnect();
      process.exit(1);
    });
}
