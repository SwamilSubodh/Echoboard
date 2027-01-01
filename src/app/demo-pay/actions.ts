"use server";

import { revalidatePath } from "next/cache";
import { isDemoGateway } from "@/gateway";
import { type Delivery, sendDemoEvent } from "@/gateway/demo";
import { withTenant } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { requirePermission } from "@/lib/permissions";
import { type Actor, requireActor } from "@/lib/tenant";
import { runPendingWork } from "@/server/billing";

/** These buttons play the gateway's part, so they only work with the demo gateway. */
async function requireDemoOwner(slug: string): Promise<Actor> {
  if (!isDemoGateway()) throw new AppError("The demo gateway is off.");
  const actor = await requireActor(slug);
  requirePermission(actor, "billing:manage");
  return actor;
}

const addMonth = (date: Date) => {
  const next = new Date(date);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return next;
};

const loadSubscriptions = (actor: Actor) =>
  withTenant(actor.organisation.id, (tx) =>
    tx.subscription.findMany({ orderBy: { createdAt: "asc" } }),
  );

/** Approves a checkout. The payment event can be sent several times, as a retry would be. */
export async function payDemoCheckout(
  slug: string,
  gatewayId: string,
  deliveries: 1 | 3,
): Promise<Delivery[]> {
  const actor = await requireDemoOwner(slug);
  const subscription = (await loadSubscriptions(actor)).find(
    (s) => s.gatewayId === gatewayId && s.status === "CREATED",
  );
  if (!subscription) return [{ event: "checkout", result: "already paid" }];

  const log = await sendDemoEvent(subscription, "authenticated");
  if (!subscription.startsAt) {
    const start = new Date();
    const period = { start, end: addMonth(start) };
    log.push(...(await sendDemoEvent(subscription, "activated", { period })));
    log.push(
      ...(await sendDemoEvent(subscription, "charged", {
        period,
        paid: true,
        deliveries: deliveries === 3 ? 3 : 1,
      })),
    );
  }
  await runPendingWork();
  revalidatePath(`/app/${slug}`, "layout");
  return log;
}

/** Plays what the gateway does when the current billing period ends. */
export async function endDemoPeriod(slug: string, cardWorks: boolean): Promise<Delivery[]> {
  const actor = await requireDemoOwner(slug);
  const log: Delivery[] = [];
  for (const s of await loadSubscriptions(actor)) {
    if (s.status === "ACTIVE" && s.cancelAtPeriodEnd) {
      log.push(...(await sendDemoEvent(s, "cancelled")));
    } else if (["AUTHENTICATED", "ACTIVE", "PAST_DUE"].includes(s.status)) {
      const start = s.currentPeriodEnd ?? s.startsAt ?? new Date();
      const period = { start, end: addMonth(start) };
      if (cardWorks) {
        log.push(...(await sendDemoEvent(s, "charged", { period, paid: true })));
      } else {
        log.push(...(await sendDemoEvent(s, s.status === "PAST_DUE" ? "halted" : "pending")));
      }
    }
  }
  await runPendingWork();
  revalidatePath(`/app/${slug}`, "layout");
  return log.length ? log : [{ event: "period end", result: "nothing to renew" }];
}
