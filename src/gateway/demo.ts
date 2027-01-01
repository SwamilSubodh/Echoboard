import { randomBytes } from "node:crypto";
import type { Subscription } from "@/generated/prisma/client";
import { PLANS } from "@/config/plans";
import { appUrl, env } from "@/lib/env";
import { sign } from "@/lib/signing";
import type { Gateway } from ".";

/**
 * A stand-in for Razorpay, for running and recording the app without an account.
 * It posts signed events, shaped like Razorpay's, to the app's real webhook
 * address. The app handles them exactly as it would handle the real ones.
 */

const id = (prefix: string) => `${prefix}_demo${randomBytes(8).toString("hex")}`;
const seconds = (date: Date) => Math.floor(date.getTime() / 1000);

export type Delivery = { event: string; result: string };

type EventOptions = { period?: { start: Date; end: Date }; paid?: boolean; deliveries?: number };

export async function sendDemoEvent(
  subscription: Pick<Subscription, "gatewayId" | "plan">,
  name: string,
  { period, paid, deliveries = 1 }: EventOptions = {},
): Promise<Delivery[]> {
  const body = JSON.stringify({
    entity: "event",
    event: `subscription.${name}`,
    created_at: seconds(new Date()),
    payload: {
      subscription: {
        entity: {
          id: subscription.gatewayId,
          current_start: period ? seconds(period.start) : null,
          current_end: period ? seconds(period.end) : null,
        },
      },
      ...(paid && {
        payment: {
          entity: { id: id("pay"), amount: PLANS[subscription.plan].pricePaise, currency: "INR" },
        },
      }),
    },
  });
  const headers = {
    "Content-Type": "application/json",
    "x-razorpay-signature": sign(body, env("RAZORPAY_WEBHOOK_SECRET")),
    "x-razorpay-event-id": id("evt"), // the same id on every delivery, as with a real retry
  };
  const results: Delivery[] = [];
  for (let i = 0; i < deliveries; i++) {
    const response = await fetch(`${appUrl()}/api/webhooks/razorpay`, {
      method: "POST",
      headers,
      body,
    });
    const { result } = (await response.json()) as { result: string };
    results.push({ event: `subscription.${name}`, result: `${response.status} ${result}` });
  }
  return results;
}

export const demoGateway: Gateway = {
  async createSubscription() {
    return id("sub");
  },
  async cancel(gatewayId, when) {
    // The plan isn't part of a cancellation event, so any value does.
    if (when === "NOW") await sendDemoEvent({ gatewayId, plan: "FREE" }, "cancelled");
  },
};
