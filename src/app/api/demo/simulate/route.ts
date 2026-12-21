import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { reconcileCompanyState } from "@/lib/domain/reconciler";
import { seedDatabase } from "../../../../../prisma/seed";

export async function POST(req: NextRequest) {
  if (process.env.NEXT_PUBLIC_DEMO_MODE !== "true") {
    return jsonError("Demo simulator is disabled.", 403);
  }
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { user } = auth;

  const body = await req.json().catch(() => null);
  const action = String(body?.action ?? "");

  if (action === "RESET_DEMO") {
    await seedDatabase(true);
    return jsonOk({ reset: true });
  }

  if (action === "FAST_FORWARD_AGE") {
    const loadId = String(body?.loadId ?? "");
    const minutes = Number(body?.minutes ?? 30);
    const load = await prisma.load.findFirst({ where: { id: loadId, companyId: user.companyId } });
    if (!load || !load.batchTime) return jsonError("Batched load not found", 404);

    const shift = (d: Date | null) => (d ? new Date(d.getTime() - minutes * 60000) : null);
    await prisma.load.update({
      where: { id: load.id },
      data: {
        batchTime: shift(load.batchTime),
        leftPlantAt: shift(load.leftPlantAt),
        reachedSiteAt: shift(load.reachedSiteAt),
        pourStartedAt: shift(load.pourStartedAt),
        pourEndedAt: shift(load.pourEndedAt),
        deliveredAt: shift(load.deliveredAt),
      },
    });
    await reconcileCompanyState(user.companyId, true);
    return jsonOk({ shiftedByMin: minutes });
  }

  if (action === "SIMULATE_GPS_STEP") {
    const loadId = String(body?.loadId ?? "");
    const step = String(body?.step ?? "MID_ROUTE");
    const load = await prisma.load.findFirst({
      where: { id: loadId, companyId: user.companyId },
      include: { order: { include: { plant: true, site: true } } },
    });
    if (!load) return jsonError("Load not found", 404);

    let lat = load.order.plant.lat;
    let lng = load.order.plant.lng;
    if (step === "LEAVE_PLANT") {
      lat = load.order.plant.lat + (load.order.site.lat - load.order.plant.lat) * 0.2;
      lng = load.order.plant.lng + (load.order.site.lng - load.order.plant.lng) * 0.2;
    } else if (step === "MID_ROUTE") {
      lat = (load.order.plant.lat + load.order.site.lat) / 2;
      lng = (load.order.plant.lng + load.order.site.lng) / 2;
    } else if (step === "ENTER_SITE") {
      lat = load.order.site.lat;
      lng = load.order.site.lng;
    } else if (step === "RETURN_PLANT") {
      lat = load.order.plant.lat;
      lng = load.order.plant.lng;
    }

    // Call tracking logic directly by updating load + triggering geofence
    const origin = req.nextUrl.origin;
    const cookie = req.headers.get("cookie") ?? "";
    const res = await fetch(`${origin}/api/tracking/location`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ loadId: load.id, lat, lng }),
    });
    const data = await res.json();
    return jsonOk({ step, lat, lng, trackingResult: data.data });
  }

  return jsonError(`Unknown simulator action: ${action}`);
}
