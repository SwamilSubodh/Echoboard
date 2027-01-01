import type { Role } from "@/generated/prisma/enums";
import { PLANS } from "@/config/plans";
import { lockOrganisation, type Tx, withTenant } from "@/lib/db";
import { appUrl, env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { canManageRole, requirePermission } from "@/lib/permissions";
import { isValidSignature, sign } from "@/lib/signing";
import type { Actor } from "@/lib/tenant";
import { audit } from "./audit";
import { queueEmail } from "./email";
import { currentSubscription } from "./entitlement";

const INVITE_DAYS = 7;

// --- Invite links ---------------------------------------------------------

type InviteToken = { inviteId: string; organisationId: string; expires: number };

/** The link carries its own data plus a signature, so editing any of it breaks it. */
export function createInviteToken(token: InviteToken): string {
  const data = Buffer.from(JSON.stringify(token)).toString("base64url");
  return `${data}.${sign(data, env("INVITE_SECRET"))}`;
}

export function readInviteToken(token: string, now = Date.now()): InviteToken {
  const [data = "", signature = ""] = token.split(".");
  if (!isValidSignature(data, signature, env("INVITE_SECRET"))) {
    throw new AppError("This invite link isn't valid.");
  }
  const parsed = JSON.parse(Buffer.from(data, "base64url").toString()) as InviteToken;
  if (parsed.expires < now) throw new AppError("This invite link has expired. Ask for a new one.");
  return parsed;
}

export const inviteLink = (invite: { id: string; organisationId: string; expiresAt: Date }) =>
  `${appUrl()}/invite/${createInviteToken({
    inviteId: invite.id,
    organisationId: invite.organisationId,
    expires: invite.expiresAt.getTime(),
  })}`;

const openInvites = () => ({ acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } });

// --- Members and invites --------------------------------------------------

export function listMembers(actor: Actor) {
  return withTenant(actor.organisation.id, async (tx) => ({
    members: await tx.membership.findMany({
      select: {
        id: true,
        role: true,
        userId: true,
        user: { select: { name: true, email: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
    invites: await tx.invite.findMany({ where: openInvites(), orderBy: { createdAt: "asc" } }),
  }));
}

async function requireFreeSeat(tx: Tx, options: { countInvites: boolean }) {
  const limit = PLANS[(await currentSubscription(tx))?.plan ?? "FREE"].members;
  const used =
    (await tx.membership.count()) +
    (options.countInvites ? await tx.invite.count({ where: openInvites() }) : 0);
  if (used >= limit) {
    throw new AppError(`This plan includes ${limit} members. Upgrade to add more.`);
  }
}

export async function inviteMember(actor: Actor, email: string, role: Role) {
  requirePermission(actor, "members:manage");
  if (role === "OWNER" || !canManageRole(actor.role, role)) {
    throw new AppError("You can't invite someone with that role.");
  }
  const organisationId = actor.organisation.id;
  return withTenant(organisationId, async (tx) => {
    // Two invites at the same moment must not both take the last seat.
    await lockOrganisation(tx, organisationId);
    if (await tx.membership.findFirst({ where: { user: { email } }, select: { id: true } })) {
      throw new AppError("That person is already a member.");
    }
    // A new invite replaces an older one to the same address.
    await tx.invite.updateMany({
      where: { email, ...openInvites() },
      data: { revokedAt: new Date() },
    });
    await requireFreeSeat(tx, { countInvites: true });
    const invite = await tx.invite.create({
      data: {
        organisationId,
        email,
        role,
        expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000),
      },
    });
    const link = inviteLink(invite);
    await queueEmail(tx, {
      organisationId,
      to: email,
      subject: `Join ${actor.organisation.name} on Echoboard`,
      body: `${actor.user.name} invited you to join ${actor.organisation.name}.\n\nAccept the invite: ${link}\n\nThe link works for ${INVITE_DAYS} days.`,
    });
    await audit(tx, organisationId, actor.user.email, "invite.sent", `${email} as ${role}`);
    return link;
  });
}

export async function revokeInvite(actor: Actor, inviteId: string) {
  requirePermission(actor, "members:manage");
  const organisationId = actor.organisation.id;
  await withTenant(organisationId, async (tx) => {
    const invite = await tx.invite.findFirst({ where: { id: inviteId, ...openInvites() } });
    if (!invite) throw new AppError("That invite is no longer open.");
    if (!canManageRole(actor.role, invite.role)) throw new AppError("Your role doesn't allow that.");
    await tx.invite.update({ where: { id: inviteId }, data: { revokedAt: new Date() } });
    await audit(tx, organisationId, actor.user.email, "invite.revoked", invite.email);
  });
}

/** What the invite page shows before the person accepts. */
export async function previewInvite(token: string) {
  const { inviteId, organisationId } = readInviteToken(token);
  return withTenant(organisationId, async (tx) => {
    const invite = await tx.invite.findFirst({
      where: { id: inviteId, organisation: { deletedAt: null }, ...openInvites() },
      include: { organisation: { select: { name: true } } },
    });
    if (!invite) throw new AppError("This invite was already used or withdrawn.");
    return { email: invite.email, role: invite.role, organisation: invite.organisation.name };
  });
}

export async function acceptInvite(user: { id: string; email: string }, token: string) {
  const { inviteId, organisationId } = readInviteToken(token);
  return withTenant(organisationId, async (tx) => {
    // Opening the link twice at once must not use it twice.
    await lockOrganisation(tx, organisationId);
    const invite = await tx.invite.findFirst({
      where: { id: inviteId, organisation: { deletedAt: null }, ...openInvites() },
      include: { organisation: { select: { slug: true } } },
    });
    if (!invite) throw new AppError("This invite was already used or withdrawn.");
    if (invite.email !== user.email) {
      throw new AppError(`This invite is for ${invite.email}. Log in with that address.`);
    }
    // The plan may have been downgraded since the invite was sent.
    await requireFreeSeat(tx, { countInvites: false });
    await tx.membership.create({
      data: { organisationId, userId: user.id, role: invite.role },
      select: { id: true },
    });
    await tx.invite.update({ where: { id: inviteId }, data: { acceptedAt: new Date() } });
    await audit(tx, organisationId, user.email, "invite.accepted", `Joined as ${invite.role}`);
    return invite.organisation.slug;
  });
}

// --- Roles ----------------------------------------------------------------

async function loadTarget(tx: Tx, actor: Actor, membershipId: string) {
  // Two owners demoting each other at once must not leave no owner.
  await lockOrganisation(tx, actor.organisation.id);
  const target = await tx.membership.findUnique({
    where: { id: membershipId },
    select: { id: true, role: true, userId: true, user: { select: { email: true } } },
  });
  if (!target) throw new AppError("That person is no longer a member.");
  return target;
}

async function requireAnotherOwner(tx: Tx) {
  if ((await tx.membership.count({ where: { role: "OWNER" } })) < 2) {
    throw new AppError("An organisation needs at least one owner.");
  }
}

export async function changeRole(actor: Actor, membershipId: string, role: Role) {
  requirePermission(actor, "members:manage");
  await withTenant(actor.organisation.id, async (tx) => {
    const target = await loadTarget(tx, actor, membershipId);
    if (!canManageRole(actor.role, target.role) || !canManageRole(actor.role, role)) {
      throw new AppError("Your role doesn't allow that.");
    }
    if (target.role === role) return;
    if (target.role === "OWNER") await requireAnotherOwner(tx);
    await tx.membership.update({ where: { id: target.id }, data: { role }, select: { id: true } });
    await audit(
      tx,
      actor.organisation.id,
      actor.user.email,
      "member.role_changed",
      `${target.user.email}: ${target.role} to ${role}`,
    );
  });
}

export async function removeMember(actor: Actor, membershipId: string) {
  await withTenant(actor.organisation.id, async (tx) => {
    const target = await loadTarget(tx, actor, membershipId);
    const leaving = target.userId === actor.user.id;
    if (!leaving) {
      requirePermission(actor, "members:manage");
      if (!canManageRole(actor.role, target.role)) throw new AppError("Your role doesn't allow that.");
    }
    if (target.role === "OWNER") await requireAnotherOwner(tx);
    await tx.membership.delete({ where: { id: target.id }, select: { id: true } });
    await audit(tx, actor.organisation.id, actor.user.email, "member.removed", target.user.email);
  });
}
