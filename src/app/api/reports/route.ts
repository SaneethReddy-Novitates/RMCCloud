import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonOk, requireSession } from "@/lib/api";
import { canAccessPlant, getPlantScopeFilter } from "@/lib/auth/rbac";

export async function GET(req: NextRequest) {
  const auth = await requireSession("VIEW_REPORTS");
  if (!auth.ok) return auth.response;
  const { user } = auth;

  const { searchParams } = new URL(req.url);
  const date =
    searchParams.get("date") ||
    new Intl.DateTimeFormat("en-CA", { timeZone: user.timeZone }).format(new Date());
  const plantId = searchParams.get("plantId");
  const plantFilter = getPlantScopeFilter(user);

  const plantWhere = {
    ...(plantFilter ? { plantId: plantFilter } : {}),
    ...(plantId && canAccessPlant(user, plantId) ? { plantId } : {}),
  };

  const [company, plants, loads, rejections, orders] = await Promise.all([
    prisma.company.findUnique({ where: { id: user.companyId } }),
    prisma.plant.findMany({
      where: { companyId: user.companyId, ...(plantFilter ? { id: plantFilter } : {}) },
    }),
    prisma.load.findMany({
      where: {
        companyId: user.companyId,
        order: { ...plantWhere, pourDate: date },
      },
      include: {
        order: { include: { site: true, customer: true, grade: true } },
        truckVehicle: true,
      },
    }),
    prisma.rejection.findMany({
      where: {
        companyId: user.companyId,
        load: { order: { ...plantWhere, pourDate: date } },
      },
      include: { load: { include: { order: { include: { site: true } } } } },
    }),
    prisma.order.findMany({
      where: { companyId: user.companyId, ...plantWhere },
      include: {
        loads: { select: { status: true, deliveredQtyM3: true, waitingMin: true, billableWaitingMin: true, ageState: true } },
      },
      orderBy: { pourDate: "desc" },
      take: 200,
    }),
  ]);

  const deliveredLoads = loads.filter((l) => ["DELIVERED", "RETURNED"].includes(l.status));
  const m3Delivered = deliveredLoads.reduce((s, l) => s + (l.deliveredQtyM3 ?? l.batchedQtyM3 ?? 0), 0);

  const batchToPourTimes = loads
    .filter((l) => l.batchTime && l.pourEndedAt)
    .map((l) => (l.pourEndedAt!.getTime() - l.batchTime!.getTime()) / 60000);
  const avgBatchToPourMin =
    batchToPourTimes.length > 0
      ? Math.round(batchToPourTimes.reduce((a, b) => a + b, 0) / batchToPourTimes.length)
      : 0;

  const amberCount = loads.filter((l) => l.amberNotifiedAt || l.ageState === "AMBER").length;
  const redCount = loads.filter((l) => l.redNotifiedAt || l.ageState === "RED").length;
  const expiredCount = loads.filter((l) => l.expiredNotifiedAt || l.ageState === "EXPIRED").length;
  const overrideBatches = loads.filter((l) => Boolean(l.overrideReason)).length;

  // Waiting time by site
  const waitBySiteMap = new Map<string, { site: string; totalWait: number; billableWait: number; count: number }>();
  for (const l of loads) {
    if (l.waitingMin == null) continue;
    const key = l.order.site.name;
    const cur = waitBySiteMap.get(key) ?? { site: key, totalWait: 0, billableWait: 0, count: 0 };
    cur.totalWait += l.waitingMin;
    cur.billableWait += l.billableWaitingMin ?? 0;
    cur.count += 1;
    waitBySiteMap.set(key, cur);
  }

  // Trips per truck
  const tripsByTruckMap = new Map<string, number>();
  for (const l of loads.filter((x) => x.batchTime && x.truckVehicle)) {
    const reg = l.truckVehicle!.registration;
    tripsByTruckMap.set(reg, (tripsByTruckMap.get(reg) ?? 0) + 1);
  }

  // Trend grouped by pourDate
  const trendMap = new Map<string, { date: string; loadsDelivered: number; m3Delivered: number; avgWaitingMin: number; expired: number }>();
  for (const o of orders) {
    const entry = trendMap.get(o.pourDate) ?? { date: o.pourDate, loadsDelivered: 0, m3Delivered: 0, avgWaitingMin: 0, expired: 0 };
    for (const l of o.loads) {
      if (["DELIVERED", "RETURNED"].includes(l.status)) {
        entry.loadsDelivered += 1;
        entry.m3Delivered += l.deliveredQtyM3 ?? 0;
      }
      if (l.ageState === "EXPIRED") entry.expired += 1;
    }
    trendMap.set(o.pourDate, entry);
  }

  return jsonOk({
    date,
    plants,
    baselines: company?.baselines ?? {},
    daily: {
      totalLoads: loads.length,
      loadsDelivered: deliveredLoads.length,
      m3Delivered: Math.round(m3Delivered * 100) / 100,
      avgBatchToPourMin,
      amberCount,
      redCount,
      expiredCount,
      overrideBatches,
      rejections,
      waitingBySite: Array.from(waitBySiteMap.values()).map((w) => ({
        site: w.site,
        avgWaitingMin: Math.round(w.totalWait / w.count),
        totalBillableWaitingMin: w.billableWait,
      })),
      tripsPerTruck: Array.from(tripsByTruckMap.entries()).map(([truck, trips]) => ({ truck, trips })),
    },
    trends: Array.from(trendMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
  });
}
