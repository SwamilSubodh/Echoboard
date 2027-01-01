import type { Subscription } from "@/generated/prisma/client";
import { PLAN_ORDER } from "@/config/plans";
import type { Tx } from "@/lib/db";

const DAY = 24 * 60 * 60 * 1000;

/** Access continues this long after a period ends, while the gateway retries a failed card. */
export const GRACE_MS = 4 * DAY;

/**
 * The subscription that decides an organisation's plan, or null for Free.
 *
 * The plan is worked out from the subscriptions each time and never stored, so it
 * can't drift out of step with them. If two are active during a plan change, the
 * higher plan wins.
 */
export function pickCurrent<T extends Pick<Subscription, "plan" | "status" | "currentPeriodEnd">>(
  subscriptions: T[],
  now = new Date(),
): T | null {
  const entitled = subscriptions.filter(
    (s) =>
      (s.status === "ACTIVE" || s.status === "PAST_DUE") &&
      s.currentPeriodEnd !== null &&
      s.currentPeriodEnd.getTime() + GRACE_MS > now.getTime(),
  );
  entitled.sort((a, b) => PLAN_ORDER.indexOf(b.plan) - PLAN_ORDER.indexOf(a.plan));
  return entitled[0] ?? null;
}

/** For use inside withTenant, which limits the query to one organisation. */
export async function currentSubscription(tx: Tx): Promise<Subscription | null> {
  return pickCurrent(await tx.subscription.findMany());
}
