import { env } from "@/lib/env";
import type { Gateway } from ".";

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const credentials = `${env("RAZORPAY_KEY_ID")}:${env("RAZORPAY_KEY_SECRET")}`;
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Basic ${Buffer.from(credentials).toString("base64")}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  const json = await response.json();
  if (!response.ok) {
    throw new Error(`Razorpay ${path}: ${json?.error?.description ?? response.status}`);
  }
  return json as T;
}

export const razorpayGateway: Gateway = {
  async createSubscription({ organisationId, plan, startsAt }) {
    const subscription = await call<{ id: string }>("POST", "/subscriptions", {
      plan_id: env(`RAZORPAY_PLAN_${plan}`),
      total_count: 120, // monthly for ten years, the longest Razorpay allows
      customer_notify: true,
      ...(startsAt && { start_at: Math.floor(startsAt.getTime() / 1000) }),
      notes: { organisationId },
    });
    return subscription.id;
  },

  async cancel(gatewayId, when) {
    try {
      await call("POST", `/subscriptions/${gatewayId}/cancel`, {
        cancel_at_cycle_end: when === "AT_PERIOD_END",
      });
    } catch (error) {
      // This may be a retry of a cancellation that already worked.
      const { status } = await call<{ status: string }>("GET", `/subscriptions/${gatewayId}`);
      if (!["cancelled", "completed", "expired"].includes(status)) throw error;
    }
  },
};
