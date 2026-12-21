import { NextRequest } from "next/server";
import Papa from "papaparse";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk, requireSession } from "@/lib/api";

interface RowError {
  row: number;
  column: string;
  problem: string;
}

export async function POST(req: NextRequest) {
  const auth = await requireSession("MANAGE_ORDERS");
  if (!auth.ok) return auth.response;
  const { user } = auth;

  const body = await req.json().catch(() => null);
  const csvText = String(body?.csvText ?? "").trim();
  const commit = Boolean(body?.commit);
  if (!csvText) return jsonError("CSV text is required.");

  const parsed = Papa.parse<Record<string, string>>(csvText, {
    header: true,
    skipEmptyLines: true,
  });

  const [plants, sites, grades, fieldOfficers] = await Promise.all([
    prisma.plant.findMany({ where: { companyId: user.companyId } }),
    prisma.site.findMany({ where: { companyId: user.companyId }, include: { customer: true } }),
    prisma.grade.findMany({ where: { companyId: user.companyId } }),
    prisma.user.findMany({
      where: { companyId: user.companyId, roles: { has: "FIELD_OFFICER" } },
    }),
  ]);

  const errors: RowError[] = [];
  const validRows: any[] = [];

  parsed.data.forEach((row, idx) => {
    const rowNum = idx + 2;
    const plantCode = (row.plantCode || row.Plant || "").trim().toUpperCase();
    const siteName = (row.siteName || row.Site || "").trim();
    const gradeCode = (row.gradeCode || row.Grade || "").trim().toUpperCase();
    const qty = Number(row.qtyM3 || row.Quantity || 0);
    const pourDate = (row.pourDate || row.Date || new Date().toISOString().slice(0, 10)).trim();
    const pourTime = (row.pourTime || row.Time || "08:00").trim();
    const pourRate = Number(row.pourRate || row.Rate || 21);
    const buildRmcRef = (row.buildRmcRef || row.Reference || "").trim();

    const plant = plants.find((p) => p.code.toUpperCase() === plantCode);
    if (!plant) errors.push({ row: rowNum, column: "plantCode", problem: `Unknown plant "${plantCode}"` });

    const site = sites.find((s) => s.name.toLowerCase().includes(siteName.toLowerCase()) && siteName.length > 0);
    if (!site) errors.push({ row: rowNum, column: "siteName", problem: `Unknown site "${siteName}"` });

    const grade = grades.find((g) => g.code.toUpperCase() === gradeCode);
    if (!grade) errors.push({ row: rowNum, column: "gradeCode", problem: `Unknown grade "${gradeCode}"` });

    if (!Number.isFinite(qty) || qty <= 0) {
      errors.push({ row: rowNum, column: "qtyM3", problem: "Quantity must be greater than 0" });
    }

    if (plant && site && grade && qty > 0) {
      validRows.push({
        plantId: plant.id,
        customerId: site.customerId,
        siteId: site.id,
        siteName: site.name,
        gradeId: grade.id,
        gradeCode: grade.code,
        orderedQtyM3: qty,
        pourDate,
        pourStartAt: new Date(`${pourDate}T${pourTime}:00+05:30`).toISOString(),
        pourRateM3PerHr: pourRate,
        fieldOfficerId: fieldOfficers[0]?.id ?? user.id,
        buildRmcRef,
      });
    }
  });

  if (!commit || errors.length > 0) {
    return jsonOk({
      preview: true,
      totalRows: parsed.data.length,
      validCount: validRows.length,
      errors,
      validRows,
    });
  }

  // Commit each valid row through standard order creation endpoint logic
  const createdNos: string[] = [];
  const origin = req.nextUrl.origin;
  const cookie = req.headers.get("cookie") ?? "";
  for (const r of validRows) {
    const res = await fetch(`${origin}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ ...r, proceedAnyway: true }),
    });
    const j = await res.json();
    if (j?.data?.order?.orderNo) createdNos.push(j.data.order.orderNo);
  }

  return jsonOk({ preview: false, importedCount: createdNos.length, orderNos: createdNos });
}
