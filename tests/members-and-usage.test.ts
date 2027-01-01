import { describe, expect, it } from "vitest";
import { softLimitOf } from "@/config/plans";
import { systemDb } from "@/lib/db";
import type { Actor } from "@/lib/tenant";
import { addFeedback, exportFeedback, listFeedback } from "@/server/feedback";
import {
  acceptInvite,
  changeRole,
  createInviteToken,
  inviteMember,
  readInviteToken,
  removeMember,
} from "@/server/members";
import { getUsage, monthStart } from "@/server/usage";
import { addMember, createOwner, createPerson, membershipOf } from "./helpers";

const tokenIn = (link: string) => link.split("/invite/")[1]!;
const entry = { kind: "BUG", customer: "Karthik", message: "It broke" } as const;
const onTeam = (actor: Actor): Actor => ({ ...actor, plan: "TEAM" });

const setUsage = (actor: Actor, count: number) =>
  systemDb.usageCounter.create({
    data: {
      organisationId: actor.organisation.id,
      metric: "feedback",
      periodStart: monthStart(),
      count,
    },
  });

describe("invites", () => {
  it("adds the invited person once, with the role they were offered", async () => {
    const owner = await createOwner();
    const person = await createPerson();
    const token = tokenIn(await inviteMember(owner, person.email, "ADMIN"));
    const results = await Promise.allSettled([
      acceptInvite(person, token),
      acceptInvite(person, token),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const memberships = await systemDb.membership.findMany({ where: { userId: person.id } });
    expect(memberships).toMatchObject([{ role: "ADMIN" }]);
  });

  it("rejects an edited link, an expired link and the wrong person", async () => {
    const owner = await createOwner();
    const person = await createPerson();
    const token = tokenIn(await inviteMember(owner, person.email, "MEMBER"));
    const [data, signature] = token.split(".") as [string, string];
    const edited = JSON.parse(Buffer.from(data, "base64url").toString());
    edited.expires += 1_000_000;
    const forged = `${Buffer.from(JSON.stringify(edited)).toString("base64url")}.${signature}`;
    expect(() => readInviteToken(forged)).toThrow("isn't valid");

    const old = createInviteToken({ inviteId: "x", organisationId: "y", expires: Date.now() - 1 });
    expect(() => readInviteToken(old)).toThrow("expired");

    await expect(acceptInvite(await createPerson(), token)).rejects.toThrow("This invite is for");
  });

  it("doesn't oversell the last seat", async () => {
    const owner = await createOwner(); // Free has 2 seats, and the owner takes one
    const results = await Promise.allSettled([
      inviteMember(owner, "one@example.com", "MEMBER"),
      inviteMember(owner, "two@example.com", "MEMBER"),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  });
});

describe("roles", () => {
  it("stops members from inviting, and admins from making or removing owners and admins", async () => {
    const owner = await createOwner();
    const member = await addMember(owner, "MEMBER");
    const admin = await addMember(owner, "ADMIN");
    const denied = /doesn't allow|can't invite/;
    await expect(inviteMember(member, "x@example.com", "MEMBER")).rejects.toThrow(denied);
    await expect(inviteMember(admin, "x@example.com", "ADMIN")).rejects.toThrow(denied);
    await expect(changeRole(admin, (await membershipOf(admin)).id, "OWNER")).rejects.toThrow(denied);
    await expect(removeMember(admin, (await membershipOf(owner)).id)).rejects.toThrow(denied);
  });

  it("always leaves one owner, even when two owners step down at once", async () => {
    const first = await createOwner();
    const second = await addMember(first, "OWNER");
    const results = await Promise.allSettled([
      changeRole(first, (await membershipOf(first)).id, "MEMBER"),
      removeMember(second, (await membershipOf(second)).id),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("doesn't let the only owner step down or leave", async () => {
    const owner = await createOwner();
    await addMember(owner, "ADMIN");
    const { id } = await membershipOf(owner);
    await expect(changeRole(owner, id, "MEMBER")).rejects.toThrow("at least one owner");
    await expect(removeMember(owner, id)).rejects.toThrow("at least one owner");
  });

  it("doesn't reach a membership in another organisation", async () => {
    const [a, b] = [await createOwner(), await createOwner()];
    const target = await membershipOf(b);
    await expect(removeMember(a, target.id)).rejects.toThrow("no longer a member");
  });
});

describe("usage limits", () => {
  it("lets exactly one of ten simultaneous requests take the last entry", async () => {
    const owner = await createOwner();
    await setUsage(owner, 19); // Free allows 20
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => addFeedback(owner, entry)),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await listFeedback(owner)).toHaveLength(1);
    expect((await getUsage(owner)).used).toBe(20);
  });

  it("warns the owner once, when usage reaches the soft limit", async () => {
    const owner = await createOwner();
    await setUsage(owner, softLimitOf(20) - 2);
    for (let i = 0; i < 4; i++) await addFeedback(owner, entry);
    const emails = await systemDb.email.findMany({
      where: { organisationId: owner.organisation.id },
    });
    expect(emails).toMatchObject([
      { to: owner.user.email, subject: "You're close to this month's limit" },
    ]);
  });

  it("doesn't count an entry that fails to save", async () => {
    const owner = await createOwner();
    const broken = { ...entry, kind: "NOT_A_KIND" as never };
    await expect(addFeedback(owner, broken)).rejects.toThrow();
    expect((await getUsage(owner)).used).toBe(0);
  });
});

describe("feature flags", () => {
  it("exports CSV on paid plans only, and defuses formulas", async () => {
    const owner = await createOwner();
    await addFeedback(owner, { ...entry, customer: '=HYPERLINK("http://bad")' });
    await expect(exportFeedback(owner)).rejects.toThrow("part of Pro and Team");
    expect(await exportFeedback(onTeam(owner))).toContain(`"'=HYPERLINK(""http://bad"")"`);
    await expect(exportFeedback(onTeam(await addMember(owner, "MEMBER")))).rejects.toThrow(
      "Your role doesn't allow that.",
    );
  });
});
