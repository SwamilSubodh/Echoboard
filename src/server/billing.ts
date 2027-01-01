import type { Subscription } from "@/generated/prisma/client";
import type { Plan } from "@/generated/prisma/enums";
import { isUpgrade, PLANS } from "@/config/plans";
import { getGateway } from "@/gateway";
import { lockOrganisation, systemDb, type Tx, withTenant } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { requirePermission } from "@/lib/permissions";
import type { Actor } from "@/lib/tenant";
import { audit } from "./audit";
import { sendQueuedEmails } from "./email";
import { pickCurrent } from "./entitlement";

const LIVE = ["AUTHENTICATED", "ACTIVE", "PAST_DUE", "HALTED"] as const;
const isLive = (s: Subscription) => (LIVE as readonly string[]).includes(s.status);

export const isEnding = (s: Subscription) => s.cancelAtPeriodEnd || s.cancelRequest !== null;

export function getBilling(actor: Actor) {
  return withTenant(actor.organisation.id, async (tx) => {
    const subscriptions = await tx.subscription.findMany();
    return {
      current: pickCurrent(subscriptions),
      scheduled: subscriptions.find((s) => s.status === "AUTHENTICATED" && !isEnding(s)) ?? null,
      payments: await tx.payment.findMany({ orderBy: { paidAt: "desc" }, take: 24 }),
    };
  });
}

/**
 * Starts a move to a paid plan and returns the gateway's subscription id.
 *
 * Razorpay can't change the plan of a subscription paid by UPI or an Indian card,
 * so every change is a new subscription that replaces the old one:
 * - an upgrade starts now, and the old one is cancelled once the new one is paid
 * - a downgrade starts when the period already paid for ends
 *
 * Nothing changes for the customer here. Only a webhook can change their plan.
 */
export async function startCheckout(actor: Actor, plan: Plan): Promise<string> {
  requirePermission(actor, "billing:manage");
  if (plan === "FREE") throw new AppError("To move to Free, cancel your plan.");
  const organisationId = actor.organisation.id;

  return withTenant(organisationId, async (tx) => {
    // A double click waits here, then reuses the subscription the first click made.
    await lockOrganisation(tx, organisationId);
    const subscriptions = await tx.subscription.findMany();
    const current = pickCurrent(subscriptions);

    if (current?.plan === plan && current.status === "ACTIVE" && !isEnding(current)) {
      throw new AppError(`You're already on ${PLANS[plan].name}.`);
    }
    if (subscriptions.some((s) => s.status === "AUTHENTICATED" && s.plan === plan && !isEnding(s))) {
      throw new AppError(`Your move to ${PLANS[plan].name} is already scheduled.`);
    }

    const startsLater =
      current?.status === "ACTIVE" &&
      !isUpgrade(current.plan, plan) &&
      current.currentPeriodEnd! > new Date();
    const startsAt = startsLater ? current.currentPeriodEnd : null;

    const unpaid = subscriptions.find(
      (s) =>
        s.status === "CREATED" &&
        s.plan === plan &&
        s.startsAt?.getTime() === startsAt?.getTime(),
    );
    if (unpaid) return unpaid.gatewayId;

    const gatewayId = await getGateway().createSubscription({ organisationId, plan, startsAt });
    await tx.subscription.create({ data: { organisationId, gatewayId, plan, startsAt } });
    await audit(
      tx,
      organisationId,
      actor.user.email,
      "plan.change_requested",
      `Opened checkout for ${PLANS[plan].name}${startsAt ? ", starting next period" : ""}`,
    );
    return gatewayId;
  });
}

/** Stops renewal. The customer keeps the plan until the period they paid for ends. */
export async function cancelPlan(actor: Actor) {
  requirePermission(actor, "billing:manage");
  const organisationId = actor.organisation.id;
  await withTenant(organisationId, async (tx) => {
    await lockOrganisation(tx, organisationId);
    const live = (await tx.subscription.findMany()).filter((s) => isLive(s) && !isEnding(s));
    if (live.length === 0) throw new AppError("There is no plan to cancel.");
    for (const s of live) {
      await requestCancel(tx, s, s.status === "ACTIVE" ? "AT_PERIOD_END" : "NOW");
    }
    await audit(tx, organisationId, actor.user.email, "plan.change_requested", "Cancelled the plan");
  });
}

/** Notes a cancellation in the database. runPendingWork then sends it to the gateway. */
async function requestCancel(tx: Tx, s: Subscription, when: "NOW" | "AT_PERIOD_END") {
  await tx.subscription.update({ where: { id: s.id }, data: { cancelRequest: when } });
}

/**
 * Keeps one live subscription per organisation: the one the customer approved last.
 * Webhooks call this after each change, so nobody goes on paying for two plans.
 * It compares approval times and not arrival order, because events can arrive late.
 */
export async function retireReplaced(tx: Tx, organisationId: string) {
  const live = (await tx.subscription.findMany({ where: { organisationId } }))
    .filter((s) => isLive(s) && s.authenticatedAt)
    .sort(
      (a, b) =>
        b.authenticatedAt!.getTime() - a.authenticatedAt!.getTime() ||
        b.createdAt.getTime() - a.createdAt.getTime(),
    );
  const [latest, ...replaced] = live;
  // If the latest is itself being cancelled, the others were dealt with then.
  if (!latest || isEnding(latest)) return;
  for (const s of replaced) {
    const waitForPeriodEnd = latest.status === "AUTHENTICATED" && s.status === "ACTIVE";
    if (!waitForPeriodEnd) await requestCancel(tx, s, "NOW");
    else if (!isEnding(s)) await requestCancel(tx, s, "AT_PERIOD_END");
  }
}

/**
 * Sends the cancellations and emails that earlier transactions left behind. It runs
 * after each change and once a day, so whatever fails is tried again.
 */
export async function runPendingWork() {
  const pending = await systemDb.subscription.findMany({
    where: { cancelRequest: { not: null }, status: { not: "CANCELLED" } },
  });
  for (const { id, gatewayId, cancelRequest } of pending) {
    try {
      await getGateway().cancel(gatewayId, cancelRequest!);
      await systemDb.subscription.updateMany({
        where: { id, cancelRequest },
        data: { cancelRequest: null, cancelAtPeriodEnd: true },
      });
    } catch (error) {
      console.error(`Subscription ${gatewayId} was not cancelled:`, error);
    }
  }
  await sendQueuedEmails();
}
