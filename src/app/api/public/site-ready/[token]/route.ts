import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";
import { SITE_HOLD_REASONS, validateSiteReadyChecks } from "@/lib/domain/lifecycles";
import { writeAudit } from "@/lib/auth/session";
import { dispatchEventNotifications } from "@/lib/notifications/service";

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
          company: { select: { name: true, timeZone: true } },
          site: { select: { name: true, address: true } },
          grade: { select: { code: true } },
        },
      },
    },
  });

  if (!st || st.purpose !== "SITE_READY") return jsonError("Invalid site-ready link.", 404);
  if (st.expiresAt < new Date()) return jsonError("This link has expired.", 410);

  return jsonOk({
    companyName: st.order.company.name,
    orderNo: st.order.orderNo,
    siteName: st.order.site.name,
    siteAddress: st.order.site.address,
    grade: st.order.grade.code,
    orderedQtyM3: st.order.orderedQtyM3,
    pourDate: st.order.pourDate,
    pourStartAt: st.order.pourStartAt,
    pumpRequired: st.order.pumpRequired,
    siteStatus: st.order.siteStatus,
    siteHoldReason: st.order.siteHoldReason,
    siteReadyChecks: st.order.siteReadyChecks,
  });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const st = await prisma.siteToken.findUnique({
    where: { token },
    include: {
      order: { include: { site: true, loads: { orderBy: { sequenceNo: "asc" } } } },
    },
  });
  if (!st || st.purpose !== "SITE_READY") return jsonError("Invalid link.", 404);
  if (st.expiresAt < new Date()) return jsonError("This link has expired.", 410);

  const body = await req.json().catch(() => null);
  const target = String(body?.siteStatus ?? "");
  const order = st.order;
  const now = new Date();

  if (target === "READY") {
    const check = validateSiteReadyChecks(body?.checks);
    if (!check.ok) return jsonError(check.error!, 400);

    const restored = order.status === "ON_HOLD" ? order.previousStatus ?? "SCHEDULED" : order.status;
    await prisma.order.update({
      where: { id: order.id },
      data: {
        siteStatus: "READY",
        siteReadyChecks: body.checks,
        siteHoldReason: null,
        status: restored,
        previousStatus: null,
        siteStatusUpdatedByName: "Site Contact (Link)",
        siteStatusUpdatedAt: now,
      },
    });

    await writeAudit({
      companyId: order.companyId,
      actorLabel: "Site Contact (Public Link)",
      action: "SITE_READY_PUBLIC",
      entityType: "Order",
      entityId: order.id,
      newValues: { siteStatus: "READY", checks: body.checks },
    });

    await dispatchEventNotifications({
      companyId: order.companyId,
      plantId: order.plantId,
      eventType: "SITE_READY",
      orderId: order.id,
      vars: { site: order.site.name, orderNo: order.orderNo, n: 1 },
    });

    return jsonOk({ siteStatus: "READY" });
  }

  if (target === "HOLD") {
    const reason = String(body?.reason ?? "");
    const notes = String(body?.notes ?? "").trim();
    if (!SITE_HOLD_REASONS.includes(reason as any)) return jsonError("Select a valid hold reason.");
    if (reason === "OTHER" && !notes) return jsonError("Notes are required for OTHER.");

    const prevStatus = order.status === "ON_HOLD" ? order.previousStatus ?? "SCHEDULED" : order.status;
    await prisma.$transaction(async (tx) => {
      await tx.order.update({
        where: { id: order.id },
        data: {
          siteStatus: "HOLD",
          siteHoldReason: reason,
          siteHoldNotes: notes || null,
          status: "ON_HOLD",
          previousStatus: prevStatus,
          siteStatusUpdatedByName: "Site Contact (Link)",
          siteStatusUpdatedAt: now,
        },
      });
      await tx.load.updateMany({
        where: { orderId: order.id, status: "QUEUED" },
        data: { status: "PLANNED" },
      });
    });

    await dispatchEventNotifications({
      companyId: order.companyId,
      plantId: order.plantId,
      eventType: "SITE_HOLD",
      orderId: order.id,
      vars: { site: order.site.name, reason: reason.replace(/_/g, " "), orderNo: order.orderNo },
    });

    return jsonOk({ siteStatus: "HOLD" });
  }

  return jsonError("Invalid action.");
}
