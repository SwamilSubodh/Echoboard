import { randomUUID } from "node:crypto";
import type { Plan, Role } from "@/generated/prisma/enums";
import { PLANS } from "@/config/plans";
import { systemDb } from "@/lib/db";
import { sign } from "@/lib/signing";
import { type Actor, loadActor } from "@/lib/tenant";
import { createOrganisation } from "@/server/organisations";
import { handleWebhook } from "@/server/webhook";

/** Each test makes its own organisations, so tests can't affect each other. */
export async function createPerson(name = "Test") {
  return systemDb.user.create({
    data: { name, email: `${randomUUID()}@example.com`, passwordHash: "unused" },
    select: { id: true, name: true, email: true },
  });
}

export async function createOwner(name = "Acme"): Promise<Actor> {
  const user = await createPerson("Owner");
  const { slug } = await createOrganisation(user, name);
  return (await loadActor(user, slug))!;
}

export async function addMember(owner: Actor, role: Role): Promise<Actor> {
  const user = await createPerson(role);
  await systemDb.membership.create({
    data: { organisationId: owner.organisation.id, userId: user.id, role },
  });
  return (await loadActor(user, owner.organisation.slug))!;
}

/** The same person again, with their current role and plan. */
export const reload = async (actor: Actor) =>
  (await loadActor(actor.user, actor.organisation.slug))!;

export const membershipOf = (actor: Actor) =>
  systemDb.membership.findFirstOrThrow({
    where: { organisationId: actor.organisation.id, userId: actor.user.id },
  });

// --- Gateway events -------------------------------------------------------

const DAY = 24 * 60 * 60;
export const NOW = Math.floor(Date.now() / 1000);

type EventInput = {
  name: string;
  gatewayId: string;
  plan?: Plan;
  /** Seconds after the start of the test. */
  at?: number;
  /** Which month of the subscription it covers, starting at 0. */
  month?: number;
  paymentId?: string;
};

export function gatewayEvent({ name, gatewayId, plan = "PRO", at = 0, month = 0, paymentId }: EventInput) {
  const hasPeriod = name === "charged" || name === "activated";
  const body = JSON.stringify({
    event: `subscription.${name}`,
    created_at: NOW + at,
    payload: {
      subscription: {
        entity: {
          id: gatewayId,
          current_start: hasPeriod ? NOW + month * 30 * DAY : null,
          current_end: hasPeriod ? NOW + (month + 1) * 30 * DAY : null,
        },
      },
      ...(name === "charged" && {
        payment: {
          entity: {
            id: paymentId ?? `pay_${randomUUID()}`,
            amount: PLANS[plan].pricePaise,
            currency: "INR",
          },
        },
      }),
    },
  });
  return { body, signature: sign(body, process.env.RAZORPAY_WEBHOOK_SECRET!), id: `evt_${randomUUID()}` };
}

export const deliver = (event: ReturnType<typeof gatewayEvent>) =>
  handleWebhook(event.body, event.signature, event.id);

export const send = (input: EventInput) => deliver(gatewayEvent(input));
