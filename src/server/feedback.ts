import type { FeedbackKind } from "@/generated/prisma/enums";
import { hasFeature } from "@/config/plans";
import { withTenant } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { requirePermission } from "@/lib/permissions";
import type { Actor } from "@/lib/tenant";
import { consumeFeedbackQuota } from "./usage";

// None of these queries mention the organisation. withTenant limits them to it.

export function listFeedback(actor: Actor) {
  return withTenant(actor.organisation.id, (tx) =>
    tx.feedback.findMany({ orderBy: { createdAt: "desc" }, take: 200 }),
  );
}

export async function addFeedback(
  actor: Actor,
  input: { kind: FeedbackKind; customer: string; message: string },
) {
  requirePermission(actor, "feedback:write");
  const organisationId = actor.organisation.id;
  // If saving fails, the transaction also undoes the count.
  await withTenant(organisationId, async (tx) => {
    await consumeFeedbackQuota(tx, organisationId, actor.plan);
    await tx.feedback.create({
      data: { ...input, organisationId, authorId: actor.user.id, authorName: actor.user.name },
    });
  });
}

export async function setFeedbackDone(actor: Actor, id: string, done: boolean) {
  requirePermission(actor, "feedback:write");
  await withTenant(actor.organisation.id, (tx) =>
    tx.feedback.updateMany({ where: { id }, data: { done } }),
  );
}

/** Deleting doesn't give quota back, or people could add and delete without limit. */
export async function deleteFeedback(actor: Actor, id: string) {
  requirePermission(actor, "feedback:delete");
  await withTenant(actor.organisation.id, (tx) => tx.feedback.deleteMany({ where: { id } }));
}

/** Quotes a CSV cell. A leading quote mark stops spreadsheets from running it as a formula. */
const cell = (value: string) => {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
};

export async function exportFeedback(actor: Actor): Promise<string> {
  requirePermission(actor, "feedback:export");
  if (!hasFeature(actor.plan, "csvExport")) throw new AppError("CSV export is part of Pro and Team.");
  const rows = await withTenant(actor.organisation.id, (tx) =>
    tx.feedback.findMany({ orderBy: { createdAt: "desc" } }),
  );
  return [
    ["Date", "Kind", "Customer", "Message", "Done", "Added by"],
    ...rows.map((r) => [
      r.createdAt.toISOString(),
      r.kind,
      r.customer,
      r.message,
      r.done ? "yes" : "no",
      r.authorName,
    ]),
  ]
    .map((row) => row.map(cell).join(","))
    .join("\r\n");
}
