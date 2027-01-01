import type { Role } from "@/generated/prisma/enums";
import { AppError } from "./errors";

const PERMISSIONS = {
  "feedback:write": ["OWNER", "ADMIN", "MEMBER"],
  "feedback:delete": ["OWNER", "ADMIN"],
  "feedback:export": ["OWNER", "ADMIN"],
  "members:manage": ["OWNER", "ADMIN"],
  "emails:view": ["OWNER", "ADMIN"],
  "audit:view": ["OWNER", "ADMIN"],
  "billing:manage": ["OWNER"],
  "organisation:delete": ["OWNER"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

/** The one place that decides what a role may do. */
export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export function requirePermission(actor: { role: Role }, permission: Permission) {
  if (!can(actor.role, permission)) throw new AppError("Your role doesn't allow that.");
}

/** Owners manage everyone. Admins manage only members, so they can't promote themselves. */
export function canManageRole(actor: Role, target: Role): boolean {
  return actor === "OWNER" || (actor === "ADMIN" && target === "MEMBER");
}
