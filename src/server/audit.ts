import type { Tx } from "@/lib/db";

export type AuditAction =
  | "organisation.created"
  | "organisation.deleted"
  | "invite.sent"
  | "invite.revoked"
  | "invite.accepted"
  | "member.role_changed"
  | "member.removed"
  | "plan.change_requested"
  | "plan.changed"
  | "payment.received"
  | "payment.failed";

export const GATEWAY_ACTOR = "payment gateway";

/** Call it in the same transaction as the change, so that neither exists without the other. */
export async function audit(
  tx: Tx,
  organisationId: string,
  actor: string,
  action: AuditAction,
  detail: string,
) {
  await tx.auditLog.create({ data: { organisationId, actor, action, detail } });
}
