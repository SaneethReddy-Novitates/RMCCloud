export const ROLE_LABELS: Record<string, string> = {
  ADMIN: "Admin",
  DISPATCHER: "Dispatcher",
  BATCHING_OPERATOR: "Batching Operator",
  DRIVER: "Truck Driver",
  FIELD_OFFICER: "Field Officer",
  PLANT_MANAGER: "Plant Manager",
  PLANT_STORES: "Stores Officer",
  QC: "Quality Control",
  MD: "Managing Director",
};

export function formatRole(role: string): string {
  return ROLE_LABELS[role] ?? role.replace(/_/g, " ");
}

export function formatRoles(roles: string[]): string {
  return roles.map(formatRole).join(" · ");
}

export const LOAD_STATUS_LABELS: Record<string, string> = {
  PLANNED: "Scheduled",
  QUEUED: "Ready to Batch",
  BATCHED: "Batched at Plant",
  IN_TRANSIT: "On the Way",
  AT_SITE: "Reached Site",
  POURING: "Pouring Now",
  POURED: "Pour Done (Need Slip)",
  DELIVERED: "Delivered",
  RETURNED: "Back at Plant",
  DIVERTED: "Diverted",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};

export function formatLoadStatus(status: string): string {
  return LOAD_STATUS_LABELS[status] ?? status.replace(/_/g, " ");
}

export const SITE_STATUS_LABELS: Record<string, string> = {
  UNKNOWN: "Waiting Check",
  UNCONFIRMED: "Waiting Check",
  READY: "Site Ready",
  HOLD: "Site On Hold",
};

export function formatSiteStatus(status: string): string {
  return SITE_STATUS_LABELS[status] ?? status;
}

export const HOLD_REASON_LABELS: Record<string, string> = {
  PUMP_NOT_READY: "Pump not ready",
  SLAB_NOT_READY: "Slab not ready",
  LABOUR_UNAVAILABLE: "Labour not available",
  ACCESS_BLOCKED: "Road / access blocked",
  CUSTOMER_REQUEST: "Customer asked to pause",
  RAIN_WEATHER: "Rain / bad weather",
  OTHER: "Other reason",
};

export function formatHoldReason(reason?: string | null): string {
  if (!reason) return "";
  return HOLD_REASON_LABELS[reason] ?? reason.replace(/_/g, " ");
}
