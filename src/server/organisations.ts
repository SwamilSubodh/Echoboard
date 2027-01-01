import { randomBytes } from "node:crypto";
import { hash } from "bcryptjs";
import { systemDb, withTenant } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { requirePermission } from "@/lib/permissions";
import type { Actor } from "@/lib/tenant";
import { Prisma } from "@/generated/prisma/client";
import { audit } from "./audit";

export async function createUser(input: { name: string; email: string; password: string }) {
  const passwordHash = await hash(input.password, 12);
  try {
    return await systemDb.user.create({
      data: { name: input.name, email: input.email, passwordHash },
      select: { id: true, name: true, email: true },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new AppError("That email already has an account. Log in instead.");
    }
    throw error;
  }
}

/** Creates the tenant and makes its creator the owner, together or not at all. */
export async function createOrganisation(user: { id: string; email: string }, name: string) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  const slug = `${base || "team"}-${randomBytes(3).toString("hex")}`;
  return systemDb.$transaction(async (tx) => {
    const organisation = await tx.organisation.create({
      data: { name, slug, memberships: { create: { userId: user.id, role: "OWNER" } } },
    });
    await audit(tx, organisation.id, user.email, "organisation.created", name);
    return organisation;
  });
}

export function listOrganisations(userId: string) {
  return systemDb.membership.findMany({
    where: { userId, organisation: { deletedAt: null } },
    include: { organisation: { select: { name: true, slug: true } } },
    orderBy: { createdAt: "asc" },
  });
}

/**
 * Hides the organisation and stops its billing. The rows stay, because the audit
 * log and the payment history must outlive it.
 */
export async function deleteOrganisation(actor: Actor, typedName: string) {
  requirePermission(actor, "organisation:delete");
  if (typedName !== actor.organisation.name) {
    throw new AppError("Type the organisation's exact name to delete it.");
  }
  const { id } = actor.organisation;
  await withTenant(id, async (tx) => {
    await tx.subscription.updateMany({
      where: { status: { in: ["AUTHENTICATED", "ACTIVE", "PAST_DUE", "HALTED"] } },
      data: { cancelRequest: "NOW" },
    });
    await tx.organisation.update({ where: { id }, data: { deletedAt: new Date() } });
    await audit(tx, id, actor.user.email, "organisation.deleted", actor.organisation.name);
  });
}
