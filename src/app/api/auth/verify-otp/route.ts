import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";
import { setSessionCookie, writeAudit } from "@/lib/auth/session";
import type { Language } from "@prisma/client";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const mobile = String(body?.mobile ?? "").replace(/\D/g, "").slice(-10);
  const otp = String(body?.otp ?? "").trim();
  const language = body?.language as Language | undefined;

  if (mobile.length !== 10 || otp.length !== 6) {
    return jsonError("Valid 10-digit mobile and 6-digit OTP are required.", 400);
  }

  const user = await prisma.user.findFirst({
    where: { mobile, isActive: true },
    include: { company: { select: { code: true } } },
  });
  if (!user) {
    return jsonError("No active user found for this mobile number.", 404);
  }

  const DEMO_COMPANY_CODES = new Set(["DECCAN", "APEX"]);
  const isDemoBypass =
    process.env.NEXT_PUBLIC_DEMO_MODE === "true" &&
    DEMO_COMPANY_CODES.has(user.company.code) &&
    otp === "123456";
  if (!isDemoBypass) {
    const latest = await prisma.otpCode.findFirst({
      where: { mobile, used: false, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    });
    if (!latest || latest.attempts >= 5) {
      return jsonError("Invalid or expired OTP.", 401);
    }
    // Atomically reserve an attempt slot so concurrent guesses cannot bypass the 5-attempt cap
    const reserved = await prisma.otpCode.updateMany({
      where: { id: latest.id, used: false, attempts: { lt: 5 } },
      data: { attempts: { increment: 1 } },
    });
    if (reserved.count !== 1) {
      return jsonError("Invalid or expired OTP.", 401);
    }
    const matches = await bcrypt.compare(otp, latest.codeHash);
    if (!matches) {
      await prisma.otpCode.updateMany({
        where: { id: latest.id, attempts: { gte: 5 } },
        data: { used: true },
      });
      return jsonError("Invalid or expired OTP.", 401);
    }
    const consumed = await prisma.otpCode.updateMany({
      where: { id: latest.id, used: false },
      data: { used: true },
    });
    if (consumed.count !== 1) {
      return jsonError("Invalid or expired OTP.", 401);
    }
  }

  if (language && ["EN", "TE", "HI"].includes(language) && language !== user.language) {
    await prisma.user.update({ where: { id: user.id }, data: { language } });
  }

  await setSessionCookie(user.id, user.companyId);
  await writeAudit({
    companyId: user.companyId,
    actorUserId: user.id,
    actorLabel: user.name,
    action: "LOGIN",
    entityType: "User",
    entityId: user.id,
    newValues: { mobile: user.mobile, language: language ?? user.language },
  });

  return jsonOk({
    userId: user.id,
    name: user.name,
    roles: user.roles,
    language: language ?? user.language,
  });
}
