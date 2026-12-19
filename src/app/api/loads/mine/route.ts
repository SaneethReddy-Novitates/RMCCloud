import { prisma } from "@/lib/db";
import { jsonOk, requireSession } from "@/lib/api";
import { computeConcreteAge } from "@/lib/domain/lifecycles";

export async function GET() {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { user } = auth;

  const loads = await prisma.load.findMany({
    where: {
      companyId: user.companyId,
      OR: [
        { driverId: user.id },
        { order: { fieldOfficerId: user.id } },
      ],
    },
    include: {
      order: {
        include: {
          plant: { select: { name: true, code: true, lat: true, lng: true } },
          customer: { select: { name: true } },
          site: { select: { id: true, name: true, address: true, lat: true, lng: true } },
          grade: { select: { code: true } },
        },
      },
      truckVehicle: { select: { registration: true, capacityM3: true } },
      events: { orderBy: { occurredAt: "asc" } },
      epod: true,
    },
    orderBy: [{ batchTime: "desc" }, { plannedBatchAt: "asc" }],
    take: 50,
  });

  const now = new Date();
  const enriched = loads.map((l) => {
    const age = computeConcreteAge({
      batchTime: l.batchTime,
      effectiveAmberMin: l.effectiveAmberMin,
      effectiveRedMin: l.effectiveRedMin,
      effectiveShelfLifeMin: l.effectiveShelfLifeMin,
      ageFrozenAt: l.ageFrozenAt,
      now,
    });
    return { ...l, ageMin: age.ageMin, remainingMin: age.remainingMin, ageState: age.ageState };
  });

  return jsonOk({ loads: enriched });
}
