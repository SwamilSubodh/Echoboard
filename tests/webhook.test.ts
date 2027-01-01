import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Plan } from "@/generated/prisma/enums";
import { systemDb } from "@/lib/db";
import type { Actor } from "@/lib/tenant";
import { cancelPlan, runPendingWork, startCheckout } from "@/server/billing";
import { deleteOrganisation } from "@/server/organisations";
import { handleWebhook } from "@/server/webhook";
import { addMember, createOwner, deliver, gatewayEvent, reload, send } from "./helpers";

const gateway = vi.hoisted(() => ({ createSubscription: vi.fn(), cancel: vi.fn() }));
vi.mock("@/gateway", () => ({ getGateway: () => gateway, isDemoGateway: () => true }));

beforeEach(() => {
  gateway.createSubscription.mockReset().mockImplementation(async () => `sub_${randomUUID()}`);
  gateway.cancel.mockReset().mockResolvedValue(undefined);
});

const planOf = async (actor: Actor) => (await reload(actor)).plan;
const orgOf = (actor: Actor) => ({ where: { organisationId: actor.organisation.id } });

async function subscribe(actor: Actor, plan: Plan, at = 0) {
  const gatewayId = await startCheckout(actor, plan);
  await send({ name: "authenticated", gatewayId, at });
  await send({ name: "activated", gatewayId, at: at + 1 });
  await send({ name: "charged", gatewayId, plan, at: at + 2 });
  await runPendingWork();
  return gatewayId;
}

/** Everything a payment should leave behind. */
const effects = async (actor: Actor) => ({
  plan: await planOf(actor),
  payments: await systemDb.payment.count(orgOf(actor)),
  receipts: await systemDb.email.count({
    where: { ...orgOf(actor).where, subject: { startsWith: "Receipt" } },
  }),
  audits: await systemDb.auditLog.count({
    where: { ...orgOf(actor).where, action: "payment.received" },
  }),
});
const ONCE = { plan: "PRO", payments: 1, receipts: 1, audits: 1 };

describe("webhook security", () => {
  it("rejects a wrong or missing signature, and a changed body", async () => {
    const owner = await createOwner();
    const gatewayId = await startCheckout(owner, "PRO");
    const event = gatewayEvent({ name: "charged", gatewayId });
    const tampered = event.body.replace("49900", "1");
    expect(tampered).not.toBe(event.body);
    for (const [body, signature] of [
      [event.body, "0".repeat(64)],
      [event.body, null],
      [tampered, event.signature],
    ] as const) {
      expect((await handleWebhook(body, signature, event.id)).status).toBe(401);
    }
    expect(await planOf(owner)).toBe("FREE");
  });

  it("gives no plan for opening a checkout without paying", async () => {
    const owner = await createOwner();
    await startCheckout(owner, "TEAM");
    expect(await planOf(owner)).toBe("FREE");
  });
});

describe("webhook idempotency", () => {
  it("applies an event once when it is delivered three times", async () => {
    const owner = await createOwner();
    const event = gatewayEvent({ name: "charged", gatewayId: await startCheckout(owner, "PRO") });
    const results = [await deliver(event), await deliver(event), await deliver(event)];
    expect(results.map((r) => r.result)).toEqual([
      "processed",
      "duplicate, ignored",
      "duplicate, ignored",
    ]);
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(await effects(owner)).toEqual(ONCE);
  });

  it("applies an event once when ten copies arrive at the same moment", async () => {
    const owner = await createOwner();
    const event = gatewayEvent({ name: "charged", gatewayId: await startCheckout(owner, "PRO") });
    const results = await Promise.all(Array.from({ length: 10 }, () => deliver(event)));
    expect(results.filter((r) => r.result === "processed")).toHaveLength(1);
    expect(await effects(owner)).toEqual(ONCE);
  });

  it("records one payment when the same payment comes under two event ids", async () => {
    const owner = await createOwner();
    const gatewayId = await startCheckout(owner, "PRO");
    const paymentId = `pay_${randomUUID()}`;
    await send({ name: "charged", gatewayId, paymentId });
    await send({ name: "charged", gatewayId, paymentId });
    expect(await effects(owner)).toEqual(ONCE);
  });

  it("leaves nothing behind when it fails, so that the retry works", async () => {
    const owner = await createOwner();
    const gatewayId = await startCheckout(owner, "PRO");
    const event = gatewayEvent({ name: "charged", gatewayId });
    // Fail on the last step: the plan change can't be written to the audit log.
    await systemDb.$executeRawUnsafe(
      `ALTER TABLE "AuditLog" ADD CONSTRAINT test_failure CHECK ("organisationId" <> '${owner.organisation.id}') NOT VALID`,
    );
    try {
      await expect(deliver(event)).rejects.toThrow();
    } finally {
      await systemDb.$executeRawUnsafe(`ALTER TABLE "AuditLog" DROP CONSTRAINT test_failure`);
    }
    expect(await effects(owner)).toEqual({ plan: "FREE", payments: 0, receipts: 0, audits: 0 });
    expect((await deliver(event)).result).toBe("processed");
    expect(await effects(owner)).toEqual(ONCE);
  });
});

describe("events out of order", () => {
  it("ends on the same plan whichever way the first events arrive", async () => {
    const owner = await createOwner();
    const gatewayId = await startCheckout(owner, "PRO");
    await send({ name: "charged", gatewayId, at: 2 });
    await send({ name: "activated", gatewayId, at: 1 });
    await send({ name: "authenticated", gatewayId, at: 0 });
    expect(await effects(owner)).toEqual(ONCE);
  });

  it("doesn't let a late failure undo a newer payment", async () => {
    const owner = await createOwner();
    const gatewayId = await subscribe(owner, "PRO");
    await send({ name: "charged", gatewayId, at: 100, month: 1 });
    await send({ name: "pending", gatewayId, at: 50 });
    const s = await systemDb.subscription.findUniqueOrThrow({ where: { gatewayId } });
    expect(s.status).toBe("ACTIVE");
  });

  it("never brings a cancelled subscription back", async () => {
    const owner = await createOwner();
    const gatewayId = await subscribe(owner, "PRO");
    await send({ name: "cancelled", gatewayId, at: 10 });
    await send({ name: "activated", gatewayId, at: 20 });
    expect(await planOf(owner)).toBe("FREE");
  });

  it("ignores events for subscriptions it doesn't know", async () => {
    const result = await send({ name: "charged", gatewayId: "sub_unknown" });
    expect(result).toEqual({ status: 200, result: "unknown subscription, ignored" });
  });
});

describe("plan changes", () => {
  it("opens one subscription when Upgrade is clicked twice", async () => {
    const owner = await createOwner();
    const ids = await Promise.all([startCheckout(owner, "PRO"), startCheckout(owner, "PRO")]);
    expect(ids[0]).toBe(ids[1]);
    expect(gateway.createSubscription).toHaveBeenCalledTimes(1);
  });

  it("upgrades at once and cancels the old subscription", async () => {
    const owner = await createOwner();
    const pro = await subscribe(owner, "PRO");
    await subscribe(await reload(owner), "TEAM", 100);
    expect(await planOf(owner)).toBe("TEAM");
    expect(gateway.cancel).toHaveBeenCalledExactlyOnceWith(pro, "NOW");
  });

  it("keeps the old plan if the upgrade is never paid", async () => {
    const owner = await createOwner();
    await subscribe(owner, "PRO");
    await startCheckout(await reload(owner), "TEAM");
    await runPendingWork();
    expect(await planOf(owner)).toBe("PRO");
    expect(gateway.cancel).not.toHaveBeenCalled();
  });

  it("tries a failed cancellation again, so nobody pays for two plans", async () => {
    const owner = await createOwner();
    const pro = await subscribe(owner, "PRO");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    gateway.cancel.mockRejectedValueOnce(new Error("gateway is down"));
    await subscribe(await reload(owner), "TEAM", 100);
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
    await runPendingWork();
    await runPendingWork();
    expect(gateway.cancel).toHaveBeenCalledTimes(2);
    expect(gateway.cancel).toHaveBeenLastCalledWith(pro, "NOW");
  });

  it.each(["old one ends first", "new one starts first"])(
    "downgrades at the end of the period: %s",
    async (order) => {
      const owner = await createOwner();
      const team = await subscribe(owner, "TEAM");
      const pro = await startCheckout(await reload(owner), "PRO");
      const { startsAt, currentPeriodEnd } = {
        ...(await systemDb.subscription.findUniqueOrThrow({
          where: { gatewayId: team },
          select: { currentPeriodEnd: true },
        })),
        ...(await systemDb.subscription.findUniqueOrThrow({
          where: { gatewayId: pro },
          select: { startsAt: true },
        })),
      };
      expect(startsAt).toEqual(currentPeriodEnd);

      await send({ name: "authenticated", gatewayId: pro, at: 100 });
      await runPendingWork();
      expect(gateway.cancel).toHaveBeenCalledExactlyOnceWith(team, "AT_PERIOD_END");
      expect(await planOf(owner)).toBe("TEAM"); // they paid for this month

      const steps = [
        () => send({ name: "cancelled", gatewayId: team, at: 200 }),
        () => send({ name: "charged", gatewayId: pro, plan: "PRO", at: 201, month: 1 }),
      ];
      if (order === "new one starts first") steps.reverse();
      for (const step of steps) await step();
      expect(await planOf(owner)).toBe("PRO");
      const live = await systemDb.subscription.findMany({
        where: { ...orgOf(owner).where, status: { not: "CANCELLED" } },
      });
      expect(live.map((s) => s.gatewayId)).toEqual([pro]);
    },
  );

  it("keeps a cancelled plan until the period ends, then moves to Free", async () => {
    const owner = await createOwner();
    const pro = await subscribe(owner, "PRO");
    await cancelPlan(await reload(owner));
    await runPendingWork();
    expect(gateway.cancel).toHaveBeenCalledExactlyOnceWith(pro, "AT_PERIOD_END");
    expect(await planOf(owner)).toBe("PRO");
    await send({ name: "cancelled", gatewayId: pro, at: 100 });
    expect(await planOf(owner)).toBe("FREE");
  });

  it("keeps access while a failed card is retried, and stops when retries end", async () => {
    const owner = await createOwner();
    const gatewayId = await subscribe(owner, "PRO");
    await send({ name: "pending", gatewayId, at: 100 });
    expect(await planOf(owner)).toBe("PRO");
    await send({ name: "halted", gatewayId, at: 200 });
    expect(await planOf(owner)).toBe("FREE");
    const emails = await systemDb.email.findMany({ ...orgOf(owner), orderBy: { createdAt: "asc" } });
    expect(emails.map((e) => e.subject)).toEqual([
      "Receipt for ₹499",
      "Your payment failed",
      "Your plan has stopped",
    ]);
  });

  it("ends access after the grace period even if no more webhooks come", async () => {
    const owner = await createOwner();
    const gatewayId = await subscribe(owner, "PRO");
    const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    await systemDb.subscription.update({
      where: { gatewayId },
      data: { currentPeriodEnd: fiveDaysAgo },
    });
    expect(await planOf(owner)).toBe("FREE");
  });

  it("stops billing when the organisation is deleted", async () => {
    const owner = await createOwner("Gone Ltd");
    const pro = await subscribe(owner, "PRO");
    await deleteOrganisation(await reload(owner), "Gone Ltd");
    await runPendingWork();
    expect(gateway.cancel).toHaveBeenCalledExactlyOnceWith(pro, "NOW");
  });

  it("lets only an owner change the plan", async () => {
    const admin = await addMember(await createOwner(), "ADMIN");
    await expect(startCheckout(admin, "PRO")).rejects.toThrow("Your role doesn't allow that.");
    await expect(cancelPlan(admin)).rejects.toThrow("Your role doesn't allow that.");
  });
});
