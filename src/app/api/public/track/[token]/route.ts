import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";
import { computeConcreteAge } from "@/lib/domain/lifecycles";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const st = await prisma.siteToken.findUnique({
    where: { token },
    include: {
      order: {
        include: {
          company: { select: { name: true } },
          plant: { select: { name: true, lat: true, lng: true } },
          site: { select: { name: true, address: true, lat: true, lng: true } },
          grade: { select: { code: true } },
          loads: {
            where: { status: { not: "CANCELLED" } },
            orderBy: { sequenceNo: "asc" },
            include: { truckVehicle: { select: { registration: true } } },
          },
        },
      },
    },
  });

  if (!st || st.purpose !== "TRACK_TRUCK") return jsonError("Invalid tracking link.", 404);
  if (st.expiresAt < new Date()) return jsonError("This tracking link has expired.", 410);

  const now = new Date();
  const loads = st.order.loads.map((l) => {
    const age = computeConcreteAge({
      batchTime: l.batchTime,
      effectiveAmberMin: l.effectiveAmberMin,
      effectiveRedMin: l.effectiveRedMin,
      effectiveShelfLifeMin: l.effectiveShelfLifeMin,
      ageFrozenAt: l.ageFrozenAt,
      now,
    });

    // P2 rule: Delivery OTP shown ONLY when truck is at site / pouring / poured; no costs shown
    const showOtp = ["AT_SITE", "POURING", "POURED"].includes(l.status);
    return {
      loadNo: l.loadNo,
      status: l.status,
      qtyM3: l.batchedQtyM3 ?? l.plannedQtyM3,
      truck: l.truckVehicle?.registration ?? null,
      liveEtaMin: l.liveEtaMin,
      lat: l.lastLat,
      lng: l.lastLng,
      ageMin: age.ageMin,
      remainingMin: age.remainingMin,
      ageState: age.ageState,
      deliveryOtp: showOtp ? l.deliveryOtpPlain : null,
    };
  });

  return jsonOk({
    companyName: st.order.company.name,
    orderNo: st.order.orderNo,
    grade: st.order.grade.code,
    orderedQtyM3: st.order.orderedQtyM3,
    plant: st.order.plant,
    site: st.order.site,
    loads,
    refreshedAt: now.toISOString(),
  });
}
