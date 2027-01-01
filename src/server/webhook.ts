import { z } from "zod";
import type { Subscription } from "@/generated/prisma/client";
import type { SubscriptionStatus } from "@/generated/prisma/enums";
import { PLANS, rupees } from "@/config/plans";
import { lockOrganisation, systemDb, type Tx } from "@/lib/db";
import { env } from "@/lib/env";
import { isValidSignature } from "@/lib/signing";
import { audit, GATEWAY_ACTOR } from "./audit";
import { retireReplaced } from "./billing";
import { queueEmailToOwners } from "./email";
import { pickCurrent } from "./entitlement";

const time = z.number().transform((seconds) => new Date(seconds * 1000));

const eventSchema = z.object({
  event: z.string(),
  created_at: time,
  payload: z.object({
    subscription: z
      .object({
        entity: z.object({
          id: z.string(),
          current_start: time.nullish(),
          current_end: time.nullish(),
        }),
      })
      .optional(),
    payment: z
      .object({
        entity: z.object({ id: z.string(), amount: z.number().int(), currency: z.string() }),
      })
      .optional(),
  }),
});

type GatewayEvent = z.infer<typeof eventSchema>;

/** The status each event puts a subscription in. Other events change nothing. */
const STATUS_AFTER: Record<string, SubscriptionStatus> = {
  "subscription.authenticated": "AUTHENTICATED",
  "subscription.activated": "ACTIVE",
  "subscription.charged": "ACTIVE",
  "subscription.pending": "PAST_DUE",
  "subscription.halted": "HALTED",
  "subscription.cancelled": "CANCELLED",
  "subscription.completed": "CANCELLED",
};

export type WebhookResult = { status: number; result: string };

/**
 * Handles one delivery from the payment gateway.
 *
 * Recording the event id and applying the event happen in one transaction:
 * - a repeated delivery finds the id already there and changes nothing
 * - two copies at once: the second waits for the first, then finds the id
 * - if anything fails, the id is rolled back too, the gateway gets an error and
 *   its retry starts from a clean state
 */
export async function handleWebhook(
  rawBody: string,
  signature: string | null,
  eventId: string | null,
): Promise<WebhookResult> {
  // The signature covers the exact bytes sent, so check it before parsing.
  if (!signature || !isValidSignature(rawBody, signature, env("RAZORPAY_WEBHOOK_SECRET"))) {
    return { status: 401, result: "invalid signature" };
  }
  if (!eventId) return { status: 400, result: "missing event id" };
  const event = eventSchema.parse(JSON.parse(rawBody));

  const result = await systemDb.$transaction(async (tx) => {
    const { count } = await tx.webhookEvent.createMany({
      data: { id: eventId, type: event.event },
      skipDuplicates: true,
    });
    if (count === 0) return "duplicate, ignored";
    return applyEvent(tx, event);
  });
  return { status: 200, result };
}

async function applyEvent(tx: Tx, event: GatewayEvent): Promise<string> {
  const gatewayId = event.payload.subscription?.entity.id;
  const nextStatus = STATUS_AFTER[event.event];
  if (!gatewayId || !nextStatus) return "not needed, ignored";

  const found = await tx.subscription.findUnique({ where: { gatewayId } });
  if (!found) return "unknown subscription, ignored";
  const { organisationId } = found;

  // Apply one event at a time per organisation, then read what earlier ones left.
  await lockOrganisation(tx, organisationId);
  const before = await tx.subscription.findMany({ where: { organisationId } });
  const planBefore = pickCurrent(before)?.plan ?? "FREE";
  const subscription = before.find((s) => s.id === found.id)!;

  if (event.event === "subscription.charged") await recordPayment(tx, subscription, event);
  await updateSubscription(tx, subscription, event, nextStatus);
  await retireReplaced(tx, organisationId);

  const after = await tx.subscription.findMany({ where: { organisationId } });
  const planAfter = pickCurrent(after)?.plan ?? "FREE";
  if (planAfter !== planBefore) {
    const detail = `${PLANS[planBefore].name} to ${PLANS[planAfter].name}`;
    await audit(tx, organisationId, GATEWAY_ACTOR, "plan.changed", detail);
  }
  return "processed";
}

async function updateSubscription(
  tx: Tx,
  s: Subscription,
  event: GatewayEvent,
  nextStatus: SubscriptionStatus,
) {
  if (s.status === "CANCELLED") return; // final: nothing brings it back

  const { current_start, current_end } = event.payload.subscription!.entity;
  const movesPeriodForward =
    current_start && current_end && (!s.currentPeriodEnd || current_end > s.currentPeriodEnd);
  const isLate = s.lastEventAt !== null && event.created_at < s.lastEventAt;
  const goesBack = nextStatus === "AUTHENTICATED" && s.status !== "CREATED";
  const changesStatus = (!isLate && !goesBack) || nextStatus === "CANCELLED";

  await tx.subscription.update({
    where: { id: s.id },
    data: {
      ...(movesPeriodForward && { currentPeriodStart: current_start, currentPeriodEnd: current_end }),
      ...(changesStatus && { status: nextStatus }),
      ...(nextStatus === "CANCELLED" && { cancelRequest: null }),
      ...(!isLate && { lastEventAt: event.created_at }),
      ...(!s.authenticatedAt && nextStatus !== "CANCELLED" && { authenticatedAt: event.created_at }),
    },
  });

  if (changesStatus && nextStatus !== s.status && ["PAST_DUE", "HALTED"].includes(nextStatus)) {
    const stopped = nextStatus === "HALTED";
    await audit(
      tx,
      s.organisationId,
      GATEWAY_ACTOR,
      "payment.failed",
      stopped ? "Retries ended, plan stopped" : "Renewal failed, retrying",
    );
    await queueEmailToOwners(tx, {
      organisationId: s.organisationId,
      subject: stopped ? "Your plan has stopped" : "Your payment failed",
      body: stopped
        ? "We couldn't renew your plan, so your organisation is now on Free. Your data is safe. Open Billing to subscribe again."
        : "We couldn't charge your payment method. We'll try again over the next few days, and your plan keeps working until then.",
    });
  }
}

async function recordPayment(tx: Tx, s: Subscription, event: GatewayEvent) {
  const payment = event.payload.payment?.entity;
  if (!payment) throw new Error("subscription.charged arrived without a payment");
  // A second guard, in case one payment is ever reported under two event ids.
  const { count } = await tx.payment.createMany({
    data: {
      organisationId: s.organisationId,
      subscriptionId: s.id,
      gatewayPaymentId: payment.id,
      plan: s.plan,
      amountPaise: payment.amount,
      currency: payment.currency,
      paidAt: event.created_at,
    },
    skipDuplicates: true,
  });
  if (count === 0) return;
  const amount = rupees(payment.amount);
  await audit(
    tx,
    s.organisationId,
    GATEWAY_ACTOR,
    "payment.received",
    `${amount} for ${PLANS[s.plan].name}`,
  );
  await queueEmailToOwners(tx, {
    organisationId: s.organisationId,
    subject: `Receipt for ${amount}`,
    body: `Thanks! We received ${amount} for the ${PLANS[s.plan].name} plan.\n\nPayment reference: ${payment.id}`,
  });
}
