import type { Plan, Role } from "@/generated/prisma/enums";
import { notFound } from "next/navigation";
import { cache } from "react";
import { currentSubscription } from "@/server/entitlement";
import { requireUser, type SessionUser } from "./auth";
import { systemDb, withTenant } from "./db";

/** Who is acting, in which organisation, with which role and plan. */
export type Actor = {
  user: SessionUser;
  organisation: { id: string; name: string; slug: string };
  role: Role;
  plan: Plan;
};

export async function loadActor(user: SessionUser, slug: string): Promise<Actor | null> {
  const membership = await systemDb.membership.findFirst({
    where: { userId: user.id, organisation: { slug, deletedAt: null } },
    include: { organisation: { select: { id: true, name: true, slug: true } } },
  });
  if (!membership) return null;
  const subscription = await withTenant(membership.organisationId, currentSubscription);
  return {
    user,
    organisation: membership.organisation,
    role: membership.role,
    plan: subscription?.plan ?? "FREE",
  };
}

/** Answers "not found" to outsiders, so they can't learn which organisations exist. */
export const requireActor = cache(async (slug: string): Promise<Actor> => {
  const user = await requireUser(`/app/${slug}`);
  return (await loadActor(user, slug)) ?? notFound();
});
