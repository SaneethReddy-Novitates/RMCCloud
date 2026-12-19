import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonOk, requireSession } from "@/lib/api";

export async function GET(req: NextRequest) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { user } = auth;

  const { searchParams } = new URL(req.url);
  const allCompanyOutbox = searchParams.get("outbox") === "true";

  const notifications = await prisma.notification.findMany({
    where: allCompanyOutbox
      ? { companyId: user.companyId }
      : { companyId: user.companyId, recipientUserId: user.id, channel: "IN_APP" },
    orderBy: { createdAt: "desc" },
    take: 80,
  });

  return jsonOk({ notifications });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { user } = auth;

  const body = await req.json().catch(() => ({}));
  if (body.id) {
    await prisma.notification.updateMany({
      where: { id: String(body.id), companyId: user.companyId, recipientUserId: user.id },
      data: { readAt: new Date() },
    });
  } else {
    await prisma.notification.updateMany({
      where: { companyId: user.companyId, recipientUserId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
  }
  return jsonOk({ ok: true });
}
