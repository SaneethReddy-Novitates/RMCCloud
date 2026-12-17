import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";
import { reconcileCompanyState } from "@/lib/domain/reconciler";

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");
  if (secret && authHeader && authHeader !== `Bearer ${secret}`) {
    return jsonError("Unauthorized", 401);
  }

  const companies = await prisma.company.findMany({ select: { id: true } });
  for (const c of companies) {
    await reconcileCompanyState(c.id, true);
  }
  return jsonOk({ reconciledCompanies: companies.length, at: new Date().toISOString() });
}
