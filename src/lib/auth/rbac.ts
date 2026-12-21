import type { Role } from "@prisma/client";

export type Action =
  | "MANAGE_MASTER_DATA"
  | "APPROVE_MIX_DESIGN"
  | "MANAGE_ORDERS"
  | "ASSIGN_RESOURCES"
  | "SET_SITE_STATUS"
  | "MARK_BATCHED"
  | "OVERRIDE_BATCH"
  | "RECORD_STAGE"
  | "CAPTURE_EPOD"
  | "DIVERT_LOAD"
  | "APPROVE_RETARDER"
  | "REJECT_LOAD"
  | "RECORD_RECEIPT"
  | "CREATE_STOCK_COUNT"
  | "APPROVE_STOCK_COUNT"
  | "VIEW_DISPATCH_BOARD"
  | "VIEW_REPORTS"
  | "VIEW_STOCK_REPORTS";

const PERMISSION_MATRIX: Record<Action, Role[]> = {
  MANAGE_MASTER_DATA: ["ADMIN", "PLANT_MANAGER"],
  APPROVE_MIX_DESIGN: ["ADMIN", "PLANT_MANAGER", "QC"],
  MANAGE_ORDERS: ["ADMIN", "DISPATCHER", "PLANT_MANAGER"],
  ASSIGN_RESOURCES: ["ADMIN", "DISPATCHER", "PLANT_MANAGER"],
  SET_SITE_STATUS: ["ADMIN", "DISPATCHER", "FIELD_OFFICER", "PLANT_MANAGER"],
  MARK_BATCHED: ["BATCHING_OPERATOR", "PLANT_MANAGER"],
  OVERRIDE_BATCH: ["DISPATCHER", "PLANT_MANAGER"],
  RECORD_STAGE: ["DISPATCHER", "DRIVER", "FIELD_OFFICER", "PLANT_MANAGER"],
  CAPTURE_EPOD: ["DRIVER", "FIELD_OFFICER"],
  DIVERT_LOAD: ["DISPATCHER", "PLANT_MANAGER"],
  APPROVE_RETARDER: ["PLANT_MANAGER", "QC"],
  REJECT_LOAD: ["DISPATCHER", "FIELD_OFFICER", "PLANT_MANAGER", "QC"],
  RECORD_RECEIPT: ["ADMIN", "PLANT_MANAGER", "PLANT_STORES"],
  CREATE_STOCK_COUNT: ["ADMIN", "PLANT_MANAGER", "PLANT_STORES"],
  APPROVE_STOCK_COUNT: ["ADMIN", "PLANT_MANAGER"],
  VIEW_DISPATCH_BOARD: ["ADMIN", "DISPATCHER", "BATCHING_OPERATOR", "PLANT_MANAGER", "QC", "MD"],
  VIEW_REPORTS: ["ADMIN", "DISPATCHER", "PLANT_MANAGER", "QC", "MD"],
  VIEW_STOCK_REPORTS: ["ADMIN", "DISPATCHER", "PLANT_MANAGER", "PLANT_STORES", "QC", "MD"],
};

export interface AuthUser {
  id: string;
  companyId: string;
  companyName: string;
  timeZone: string;
  name: string;
  mobile: string;
  language: "EN" | "TE" | "HI";
  roles: Role[];
  plantIds: string[];
}

export function hasRole(user: Pick<AuthUser, "roles">, ...roles: Role[]): boolean {
  return user.roles.some((r) => roles.includes(r));
}

export function isGlobalScope(user: Pick<AuthUser, "roles">): boolean {
  return hasRole(user, "ADMIN", "MD");
}

/**
 * FR-ROL-01 & AC-30: Check if user's roles permit action.
 */
export function canPerform(user: Pick<AuthUser, "roles">, action: Action): boolean {
  const allowed = PERMISSION_MATRIX[action];
  return user.roles.some((r) => allowed.includes(r));
}

export function canAccessPlant(user: Pick<AuthUser, "roles" | "plantIds">, plantId: string): boolean {
  if (isGlobalScope(user)) return true;
  return user.plantIds.includes(plantId);
}

export function getPlantScopeFilter(user: Pick<AuthUser, "roles" | "plantIds">) {
  if (isGlobalScope(user)) return undefined;
  return { in: user.plantIds };
}
