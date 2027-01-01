"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { FeedbackKind, Plan, Role } from "@/generated/prisma/enums";
import { requireUser } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { type Actor, requireActor } from "@/lib/tenant";
import { cancelPlan, runPendingWork, startCheckout } from "@/server/billing";
import { addFeedback, deleteFeedback, setFeedbackDone } from "@/server/feedback";
import {
  acceptInvite,
  changeRole,
  inviteMember,
  removeMember,
  revokeInvite,
} from "@/server/members";
import { createOrganisation, createUser, deleteOrganisation } from "@/server/organisations";

// Anyone can call a server action with any arguments. So each one reads the actor
// from the session, and the function it calls checks that actor's permission.

export type FormState = { error?: string; message?: string };

const text = (max: number) => z.string().trim().min(1).max(max);
const email = z.string().trim().toLowerCase().pipe(z.email());
const id = z.string().min(1);

/** Turns expected errors into a message. Anything else is a bug and is thrown. */
async function report(work: () => Promise<string | void>): Promise<FormState> {
  try {
    return { message: (await work()) ?? undefined };
  } catch (error) {
    if (error instanceof AppError) return { error: error.message };
    if (error instanceof z.ZodError) return { error: "Check the form and try again." };
    throw error;
  }
}

/** Runs a change inside one organisation, then refreshes its pages. */
async function inOrganisation(slug: string, work: (actor: Actor) => Promise<string | void>) {
  const actor = await requireActor(slug);
  const state = await report(() => work(actor));
  after(runPendingWork);
  revalidatePath(`/app/${slug}`, "layout");
  return state;
}

// --- Accounts and organisations -------------------------------------------

export async function signUp(data: FormData): Promise<FormState> {
  return report(async () => {
    const input = z
      // bcrypt ignores everything past 72 bytes
      .object({ name: text(80), email, password: z.string().min(8).max(72) })
      .parse(Object.fromEntries(data));
    await createUser(input);
  });
}

export async function createOrganisationAction(_: FormState, data: FormData): Promise<FormState> {
  const user = await requireUser();
  let slug = "";
  const state = await report(async () => {
    slug = (await createOrganisation(user, text(60).parse(data.get("name")))).slug;
  });
  if (slug) redirect(`/app/${slug}`);
  return state;
}

export async function deleteOrganisationAction(
  slug: string,
  _: FormState,
  data: FormData,
): Promise<FormState> {
  const state = await inOrganisation(slug, (actor) =>
    deleteOrganisation(actor, String(data.get("name"))),
  );
  return state.error ? state : redirect("/app");
}

// --- Members --------------------------------------------------------------

export async function inviteAction(slug: string, _: FormState, data: FormData) {
  return inOrganisation(slug, async (actor) => {
    const input = z
      .object({ email, role: z.enum(Role) })
      .parse({ email: data.get("email"), role: data.get("role") });
    await inviteMember(actor, input.email, input.role);
    return `Invite sent to ${input.email}.`;
  });
}

export async function revokeInviteAction(slug: string, inviteId: string) {
  return inOrganisation(slug, (actor) => revokeInvite(actor, id.parse(inviteId)));
}

export async function changeRoleAction(
  slug: string,
  membershipId: string,
  _: FormState,
  data: FormData,
) {
  return inOrganisation(slug, async (actor) => {
    await changeRole(actor, id.parse(membershipId), z.enum(Role).parse(data.get("role")));
    return "Role saved.";
  });
}

export async function removeMemberAction(slug: string, membershipId: string) {
  return inOrganisation(slug, (actor) => removeMember(actor, id.parse(membershipId)));
}

export async function acceptInviteAction(token: string): Promise<FormState> {
  const user = await requireUser(`/invite/${token}`);
  let slug = "";
  const state = await report(async () => {
    slug = await acceptInvite(user, token);
  });
  if (slug) redirect(`/app/${slug}`);
  return state;
}

// --- Feedback -------------------------------------------------------------

export async function addFeedbackAction(slug: string, _: FormState, data: FormData) {
  return inOrganisation(slug, async (actor) => {
    const input = z
      .object({ kind: z.enum(FeedbackKind), customer: text(80), message: text(1000) })
      .parse({
        kind: data.get("kind"),
        customer: data.get("customer"),
        message: data.get("message"),
      });
    await addFeedback(actor, input);
    return "Feedback added.";
  });
}

export async function setFeedbackDoneAction(slug: string, feedbackId: string, done: boolean) {
  return inOrganisation(slug, (actor) =>
    setFeedbackDone(actor, id.parse(feedbackId), z.boolean().parse(done)),
  );
}

export async function deleteFeedbackAction(slug: string, feedbackId: string) {
  return inOrganisation(slug, (actor) => deleteFeedback(actor, id.parse(feedbackId)));
}

// --- Billing --------------------------------------------------------------

export async function startCheckoutAction(
  slug: string,
  plan: Plan,
): Promise<FormState & { gatewayId?: string }> {
  let gatewayId: string | undefined;
  const state = await inOrganisation(slug, async (actor) => {
    gatewayId = await startCheckout(actor, z.enum(Plan).parse(plan));
  });
  return { ...state, gatewayId };
}

export async function cancelPlanAction(slug: string) {
  return inOrganisation(slug, async (actor) => {
    await cancelPlan(actor);
    return "Your plan won’t renew.";
  });
}
