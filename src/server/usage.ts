import type { Plan } from "@/generated/prisma/enums";
import { PLANS, softLimitOf } from "@/config/plans";
import { type Tx, withTenant } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/tenant";
import { queueEmailToOwners } from "./email";

const METRIC = "feedback";

/** Usage is counted per calendar month, in UTC. */
export const monthStart = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

/**
 * Counts one use, or throws if the month's limit is reached.
 *
 * The check and the increment are one UPDATE statement. Reading the count first
 * and writing it back later would let two requests both see "19 of 20" and both pass.
 */
export async function consumeFeedbackQuota(tx: Tx, organisationId: string, plan: Plan) {
  const limit = PLANS[plan].feedbackPerMonth;
  const key = { organisationId, metric: METRIC, periodStart: monthStart() };
  await tx.usageCounter.createMany({ data: key, skipDuplicates: true });
  const [counter] = await tx.usageCounter.updateManyAndReturn({
    where: { ...key, count: { lt: limit } },
    data: { count: { increment: 1 } },
  });
  if (!counter) {
    throw new AppError(`You've used all ${limit} entries for this month. Upgrade to add more.`);
  }
  // Exactly one request lands on this number, so the warning goes out once a month.
  if (counter.count === softLimitOf(limit)) {
    await queueEmailToOwners(tx, {
      organisationId,
      subject: "You're close to this month's limit",
      body: `Your team has used ${counter.count} of ${limit} feedback entries this month. Adding stops at ${limit}.`,
    });
  }
}

export function getUsage(actor: Actor) {
  return withTenant(actor.organisation.id, async (tx) => {
    const history = await tx.usageCounter.findMany({
      where: { metric: METRIC },
      orderBy: { periodStart: "desc" },
      take: 6,
    });
    const thisMonth = monthStart().getTime();
    return {
      used: history.find((h) => h.periodStart.getTime() === thisMonth)?.count ?? 0,
      limit: PLANS[actor.plan].feedbackPerMonth,
      members: await tx.membership.count(),
      memberLimit: PLANS[actor.plan].members,
      history,
    };
  });
}
