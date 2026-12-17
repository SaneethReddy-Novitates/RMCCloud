import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const mobile = String(body?.mobile ?? "").replace(/\D/g, "").slice(-10);
  if (mobile.length !== 10) {
    return jsonError("Enter a valid 10-digit mobile number.", 400);
  }

  const user = await prisma.user.findFirst({
    where: { mobile, isActive: true },
    include: { company: { select: { name: true, code: true } } },
  });

  if (!user) {
    return jsonError("No active user found for this mobile number.", 404);
  }

  const code = String(Math.floor(100000 + Math.random() * 900000));
  const codeHash = await bcrypt.hash(code, 6);

  await prisma.$transaction([
    prisma.otpCode.updateMany({
      where: { mobile, used: false },
      data: { used: true },
    }),
    prisma.otpCode.create({
      data: {
        mobile,
        codeHash,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      },
    }),
  ]);

  const DEMO_COMPANY_CODES = new Set(["DECCAN", "APEX"]);
  const isDemo =
    process.env.NEXT_PUBLIC_DEMO_MODE === "true" && DEMO_COMPANY_CODES.has(user.company.code);
  return jsonOk({
    sent: true,
    companyName: user.company.name,
    userName: user.name,
    demoOtp: isDemo ? code : undefined,
  });
}
