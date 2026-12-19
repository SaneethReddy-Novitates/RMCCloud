import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import type { AuthUser } from "./rbac";

export const SESSION_COOKIE_NAME = "rmc_session";

function getSecretKey(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("SESSION_SECRET environment variable must be configured in production.");
    }
    return new TextEncoder().encode("rmc-cloud-dev-session-secret-change-in-production-32chars");
  }
  return new TextEncoder().encode(secret);
}

export async function createSessionToken(payload: { userId: string; companyId: string }): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(getSecretKey());
}

export async function setSessionCookie(userId: string, companyId: string): Promise<void> {
  const token = await createSessionToken({ userId, companyId });
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 12,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function getSessionUser(): Promise<AuthUser | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!token) return null;

    const { payload } = await jwtVerify(token, getSecretKey());
    const userId = payload.userId as string | undefined;
    const companyId = payload.companyId as string | undefined;
    if (!userId || !companyId) return null;

    const user = await prisma.user.findFirst({
      where: { id: userId, companyId, isActive: true },
      include: {
        company: { select: { name: true, timeZone: true } },
        userPlants: { select: { plantId: true } },
      },
    });

    if (!user) return null;

    return {
      id: user.id,
      companyId: user.companyId,
      companyName: user.company.name,
      timeZone: user.company.timeZone,
      name: user.name,
      mobile: user.mobile,
      language: user.language,
      roles: user.roles,
      plantIds: user.userPlants.map((up) => up.plantId),
    };
  } catch {
    return null;
  }
}

export async function writeAudit(params: {
  companyId: string;
  actorUserId?: string | null;
  actorLabel: string;
  action: string;
  entityType: string;
  entityId: string;
  oldValues?: unknown;
  newValues?: unknown;
  metadata?: unknown;
}) {
  await prisma.auditEntry.create({
    data: {
      companyId: params.companyId,
      actorUserId: params.actorUserId ?? null,
      actorLabel: params.actorLabel,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      oldValues: params.oldValues !== undefined ? (params.oldValues as object) : undefined,
      newValues: params.newValues !== undefined ? (params.newValues as object) : undefined,
      metadata: params.metadata !== undefined ? (params.metadata as object) : undefined,
    },
  });
}
