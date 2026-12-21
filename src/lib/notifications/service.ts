import { prisma } from "@/lib/db";
import type { NotificationChannel, Role } from "@prisma/client";
import { CRITICAL_EVENTS, renderNotificationText, type NotificationEventType } from "@/lib/i18n/messages";

function isWithinQuietHours(startHHMM: string, endHHMM: string, now: Date, timeZone: string): boolean {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const cur = fmt.format(now);
  if (startHHMM <= endHHMM) {
    return cur >= startHHMM && cur < endHHMM;
  }
  return cur >= startHHMM || cur < endHHMM;
}

export async function dispatchEventNotifications(params: {
  companyId: string;
  plantId: string;
  eventType: NotificationEventType;
  actorUserId?: string | null;
  orderId?: string | null;
  loadId?: string | null;
  driverId?: string | null;
  fieldOfficerId?: string | null;
  extraFieldOfficerId?: string | null;
  siteId?: string | null;
  vars: Record<string, string | number>;
  dedupePrefix?: string;
  overrideRoles?: Role[];
  fallbackRoles?: Role[];
  overrideChannels?: NotificationChannel[];
}) {
  const company = await prisma.company.findUnique({ where: { id: params.companyId } });
  if (!company) return;

  const isCritical = CRITICAL_EVENTS.includes(params.eventType);

  // Resolve rule: plant override -> company default
  let rule = await prisma.notificationRule.findFirst({
    where: { companyId: params.companyId, plantId: params.plantId, eventType: params.eventType },
  });
  if (!rule) {
    rule = await prisma.notificationRule.findFirst({
      where: { companyId: params.companyId, plantId: null, eventType: params.eventType },
    });
  }
  if (rule && !rule.isActive && !params.overrideRoles) return;

  const targetRoles = params.overrideRoles ?? rule?.recipientRoles ?? params.fallbackRoles ?? [];
  const channels = params.overrideChannels ?? rule?.channels ?? ["IN_APP"];
  const includeSiteContacts = rule?.includeSiteContacts ?? false;

  const recipientUserMap = new Map<
    string,
    { id: string; name: string; mobile: string; language: "EN" | "TE" | "HI"; quietHoursStart: string; quietHoursEnd: string }
  >();

  // Resolve specific driver / field officers
  const specificIds = [params.driverId, params.fieldOfficerId, params.extraFieldOfficerId].filter(
    (x): x is string => Boolean(x)
  );
  if (specificIds.length > 0) {
    const specificUsers = await prisma.user.findMany({
      where: { companyId: params.companyId, id: { in: specificIds }, isActive: true },
    });
    for (const u of specificUsers) {
      if (
        (u.id === params.driverId && targetRoles.includes("DRIVER")) ||
        ((u.id === params.fieldOfficerId || u.id === params.extraFieldOfficerId) &&
          targetRoles.includes("FIELD_OFFICER"))
      ) {
        recipientUserMap.set(u.id, u);
      }
    }
  }

  // Resolve plant-scoped & global roles
  const plantRoles = targetRoles.filter((r) => r !== "DRIVER" && r !== "FIELD_OFFICER");
  if (plantRoles.length > 0) {
    const roleUsers = await prisma.user.findMany({
      where: {
        companyId: params.companyId,
        isActive: true,
        roles: { hasSome: plantRoles },
        OR: [
          { roles: { hasSome: ["ADMIN", "MD"] } },
          { userPlants: { some: { plantId: params.plantId } } },
        ],
      },
    });
    for (const u of roleUsers) {
      recipientUserMap.set(u.id, u);
    }
  }

  // FR-NTF-02: Do not notify the person who caused the event
  if (params.actorUserId) {
    recipientUserMap.delete(params.actorUserId);
  }

  const now = new Date();
  const records: Parameters<typeof prisma.notification.create>[0]["data"][] = [];

  for (const user of recipientUserMap.values()) {
    const muted =
      !isCritical &&
      isWithinQuietHours(user.quietHoursStart, user.quietHoursEnd, now, company.timeZone);
    const { title, body } = renderNotificationText(params.eventType, user.language, params.vars);

    for (const ch of channels) {
      if (ch === "WHATSAPP") continue; // WhatsApp is for site contacts
      if (muted && ch !== "IN_APP") continue;

      const dedupeKey = params.dedupePrefix
        ? `${params.dedupePrefix}:${user.id}:${ch}`
        : undefined;

      records.push({
        companyId: params.companyId,
        eventType: params.eventType,
        recipientUserId: user.id,
        recipientPhone: user.mobile,
        recipientName: user.name,
        channel: ch,
        language: user.language,
        title,
        body,
        status: "DELIVERED",
        attempts: 1,
        isCritical,
        sentAt: now,
        deliveredAt: now,
        orderId: params.orderId ?? null,
        loadId: params.loadId ?? null,
        dedupeKey,
      });
    }
  }

  // Site contacts (WhatsApp or SMS fallback if no WhatsApp)
  if (includeSiteContacts && params.siteId) {
    const contacts = await prisma.siteContact.findMany({
      where: { companyId: params.companyId, siteId: params.siteId },
    });
    const { title, body } = renderNotificationText(params.eventType, "EN", params.vars);
    for (const c of contacts) {
      const ch: NotificationChannel = c.receivesWhatsapp ? "WHATSAPP" : "SMS";
      const dedupeKey = params.dedupePrefix
        ? `${params.dedupePrefix}:contact:${c.id}:${ch}`
        : undefined;
      records.push({
        companyId: params.companyId,
        eventType: params.eventType,
        recipientPhone: c.mobile,
        recipientName: `${c.name} (Site Contact)`,
        channel: ch,
        language: "EN",
        title,
        body,
        status: "DELIVERED",
        attempts: 1,
        isCritical,
        sentAt: now,
        deliveredAt: now,
        orderId: params.orderId ?? null,
        loadId: params.loadId ?? null,
        dedupeKey,
      });
    }
  }

  for (const data of records) {
    try {
      await prisma.notification.create({ data });
    } catch {
      // Ignore unique dedupeKey collisions
    }
  }
}
