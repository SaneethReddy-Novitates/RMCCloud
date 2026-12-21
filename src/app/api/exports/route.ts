import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/db";
import { jsonError, requireSession } from "@/lib/api";
import { canAccessPlant, getPlantScopeFilter } from "@/lib/auth/rbac";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const type = searchParams.get("type") || "loads";
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const plantId = searchParams.get("plantId");

  const auth = await requireSession(type === "stock" ? "VIEW_STOCK_REPORTS" : "VIEW_REPORTS");
  if (!auth.ok) return auth.response;
  const { user } = auth;

  const plantFilter = getPlantScopeFilter(user);
  const plantWhere = {
    ...(plantFilter ? { plantId: plantFilter } : {}),
    ...(plantId && canAccessPlant(user, plantId) ? { plantId } : {}),
  };

  const wb = new ExcelJS.Workbook();

  if (type === "loads") {
    const loads = await prisma.load.findMany({
      where: {
        companyId: user.companyId,
        order: {
          ...plantWhere,
          ...(from || to
            ? {
                pourDate: {
                  ...(from ? { gte: from } : {}),
                  ...(to ? { lte: to } : {}),
                },
              }
            : {}),
        },
      },
      include: {
        order: { include: { customer: true, site: true, grade: true, plant: true } },
        truckVehicle: true,
        driver: true,
        epod: true,
      },
      orderBy: { createdAt: "desc" },
    });

    const ws = wb.addWorksheet("Loads Billing Export");
    ws.columns = [
      { header: "Load / Challan No", key: "loadNo", width: 20 },
      { header: "Order No", key: "orderNo", width: 18 },
      { header: "Build RMC Ref", key: "buildRmcRef", width: 16 },
      { header: "Plant", key: "plant", width: 12 },
      { header: "Customer", key: "customer", width: 24 },
      { header: "Site", key: "site", width: 26 },
      { header: "Grade", key: "grade", width: 10 },
      { header: "Planned m3", key: "plannedQty", width: 12 },
      { header: "Delivered m3", key: "deliveredQty", width: 14 },
      { header: "Truck", key: "truck", width: 14 },
      { header: "Driver", key: "driver", width: 18 },
      { header: "Batched At", key: "batchTime", width: 20 },
      { header: "Left Plant", key: "leftPlant", width: 20 },
      { header: "Reached Site", key: "reachedSite", width: 20 },
      { header: "Pour Started", key: "pourStarted", width: 20 },
      { header: "Pour Ended", key: "pourEnded", width: 20 },
      { header: "Waiting (min)", key: "waitingMin", width: 14 },
      { header: "Billable Waiting (min)", key: "billableWaitingMin", width: 20 },
      { header: "e-POD Receiver", key: "receiver", width: 18 },
      { header: "OTP Verified", key: "otpVerified", width: 14 },
      { header: "Outcome / Status", key: "status", width: 14 },
    ];

    for (const l of loads) {
      ws.addRow({
        loadNo: l.loadNo,
        orderNo: l.order.orderNo,
        buildRmcRef: l.order.buildRmcRef ?? "",
        plant: l.order.plant.code,
        customer: l.order.customer.name,
        site: l.order.site.name,
        grade: l.order.grade.code,
        plannedQty: l.plannedQtyM3,
        deliveredQty: l.deliveredQtyM3 ?? "",
        truck: l.truckVehicle?.registration ?? "",
        driver: l.driver?.name ?? "",
        batchTime: l.batchTime?.toISOString() ?? "",
        leftPlant: l.leftPlantAt?.toISOString() ?? "",
        reachedSite: l.reachedSiteAt?.toISOString() ?? "",
        pourStarted: l.pourStartedAt?.toISOString() ?? "",
        pourEnded: l.pourEndedAt?.toISOString() ?? "",
        waitingMin: l.waitingMin ?? "",
        billableWaitingMin: l.billableWaitingMin ?? "",
        receiver: l.epod?.receiverName ?? "",
        otpVerified: l.epod ? (l.epod.otpVerified ? "Yes" : "Signature") : "",
        status: l.status,
      });
    }
  } else if (type === "stock") {
    const movements = await prisma.stockMovement.findMany({
      where: {
        companyId: user.companyId,
        ...plantWhere,
      },
      include: { plant: true, material: true },
      orderBy: { createdAt: "desc" },
      take: 2000,
    });

    const ws = wb.addWorksheet("Stock Movements");
    ws.columns = [
      { header: "Timestamp", key: "createdAt", width: 22 },
      { header: "Plant", key: "plant", width: 14 },
      { header: "Material Code", key: "code", width: 16 },
      { header: "Material Name", key: "name", width: 26 },
      { header: "Type", key: "type", width: 14 },
      { header: "Qty Delta", key: "qtyDelta", width: 14 },
      { header: "Unit", key: "unit", width: 10 },
      { header: "Reference", key: "ref", width: 20 },
      { header: "Notes", key: "notes", width: 30 },
    ];

    for (const m of movements) {
      ws.addRow({
        createdAt: m.createdAt.toISOString(),
        plant: m.plant.code,
        code: m.material.code,
        name: m.material.name,
        type: m.type,
        qtyDelta: m.qtyDelta,
        unit: m.material.unit,
        ref: m.referenceId ?? "",
        notes: m.notes ?? "",
      });
    }
  } else {
    return jsonError("Unsupported export type");
  }

  const buffer = await wb.xlsx.writeBuffer();
  return new NextResponse(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="rmc-${type}-export.xlsx"`,
    },
  });
}
