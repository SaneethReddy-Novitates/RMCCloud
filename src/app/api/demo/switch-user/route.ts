import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";
import { setSessionCookie, writeAudit } from "@/lib/auth/session";

export async function POST(req: NextRequest) {
  if (process.env.NEXT_PUBLIC_DEMO_MODE !== "true") {
    return jsonError("Demo mode is disabled.", 403);
  }
  const body = await req.json().catch(() => null);
  const userId = String(body?.userId ?? "");
  const user = await prisma.user.findFirst({
    where: {
      id: userId,
      isActive: true,
      company: { code: { in: ["DECCAN", "APEX"] } },
    },
  });
  if (!user) return jsonError("Demo user not found", 404);

  await setSessionCookie(user.id, user.companyId);
  await writeAudit({
    companyId: user.companyId,
    actorUserId: user.id,
    actorLabel: user.name,
    action: "DEMO_SWITCH_USER",
    entityType: "User",
    entityId: user.id,
  });

  return jsonOk({ userId: user.id, name: user.name, roles: user.roles });
}
