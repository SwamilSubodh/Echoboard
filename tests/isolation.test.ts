import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { systemDb, withTenant } from "@/lib/db";
import { loadActor } from "@/lib/tenant";
import { addFeedback, deleteFeedback, listFeedback, setFeedbackDone } from "@/server/feedback";
import { addMember, createOwner } from "./helpers";

const entry = { kind: "IDEA", customer: "Nisha", message: "Secret of org B" } as const;

async function twoOrganisations() {
  const [a, b] = [await createOwner("A"), await createOwner("B")];
  await addFeedback(b, entry);
  const [row] = await listFeedback(b);
  return { a, b, row: row! };
}

describe("tenant isolation", () => {
  it("shows an organisation only its own rows, even when the query has no filter", async () => {
    const { a, b } = await twoOrganisations();
    expect(await listFeedback(a)).toEqual([]);
    expect(await listFeedback(b)).toHaveLength(1);
  });

  it("finds nothing when org A asks for org B's rows by id", async () => {
    const { a, b, row } = await twoOrganisations();
    const found = await withTenant(a.organisation.id, async (tx) => [
      await tx.feedback.findUnique({ where: { id: row.id } }),
      await tx.organisation.findUnique({ where: { id: b.organisation.id } }),
      await tx.user.findUnique({ where: { id: b.user.id }, select: { email: true } }),
      await tx.membership.findFirst({ where: { organisationId: b.organisation.id } }),
      await tx.subscription.findFirst({ where: { organisationId: b.organisation.id } }),
    ]);
    expect(found).toEqual([null, null, null, null, null]);
  });

  it("holds for raw SQL too", async () => {
    const { a } = await twoOrganisations();
    const rows = await withTenant(a.organisation.id, (tx) => tx.$queryRaw`SELECT * FROM "Feedback"`);
    expect(rows).toEqual([]);
  });

  it("doesn't let org A change or delete org B's rows", async () => {
    const { a, b, row } = await twoOrganisations();
    await setFeedbackDone(a, row.id, true);
    await deleteFeedback(a, row.id);
    expect(await listFeedback(b)).toMatchObject([{ id: row.id, done: false }]);
  });

  it("doesn't let org A write a row into org B", async () => {
    const { a, b } = await twoOrganisations();
    const write = withTenant(a.organisation.id, (tx) =>
      tx.feedback.create({
        data: { ...entry, organisationId: b.organisation.id, authorId: "x", authorName: "x" },
      }),
    );
    await expect(write).rejects.toThrow(/row-level security/);
  });

  it("shows nothing if the organisation is never set", async () => {
    await twoOrganisations();
    const rows = await systemDb.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('role', 'app_tenant', true)`;
      return tx.feedback.findMany();
    });
    expect(rows).toEqual([]);
    await expect(withTenant("", async () => "ran")).rejects.toThrow(/needs an organisation/);
  });

  it("keeps organisations apart when their requests run at the same time", async () => {
    const { a, b } = await twoOrganisations();
    const reads = await Promise.all(
      Array.from({ length: 30 }, (_, i) => listFeedback(i % 2 ? a : b)),
    );
    reads.forEach((rows, i) => expect(rows).toHaveLength(i % 2 ? 0 : 1));
  });

  it("gives outsiders no access through the address", async () => {
    const { a, b } = await twoOrganisations();
    expect(await loadActor(a.user, b.organisation.slug)).toBeNull();
  });

  it("hides password hashes and keeps the audit log append-only", async () => {
    const { a } = await twoOrganisations();
    const denied = /permission denied/;
    const inA = (sql: string) =>
      withTenant(a.organisation.id, (tx) => tx.$executeRawUnsafe(sql));
    await expect(inA(`SELECT "passwordHash" FROM "User"`)).rejects.toThrow(denied);
    await expect(inA(`DELETE FROM "AuditLog"`)).rejects.toThrow(denied);
    await expect(inA(`UPDATE "AuditLog" SET "detail" = ''`)).rejects.toThrow(denied);
  });

  it("covers every table that has an organisationId", async () => {
    const unprotected = await systemDb.$queryRaw`
      SELECT c.relname FROM pg_class c
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'organisationId'
      WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
        AND NOT (c.relrowsecurity AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid))`;
    expect(unprotected).toEqual([]);
  });

  it("allows the unfiltered client only in the files that need it", () => {
    const allowed = [
      "lib/auth.ts", // signing in
      "lib/db.ts",
      "lib/tenant.ts", // checking membership
      "server/billing.ts", // retrying cancellations
      "server/email.ts", // sending the outbox
      "server/organisations.ts", // sign-up and the organisation list
      "server/webhook.ts",
    ];
    const src = join(import.meta.dirname, "../src");
    const users = (readdirSync(src, { recursive: true }) as string[])
      .map((file) => file.replaceAll("\\", "/"))
      .filter((file) => /\.tsx?$/.test(file) && !file.startsWith("generated/"))
      .filter((file) => readFileSync(join(src, file), "utf8").includes("systemDb"));
    expect(users.sort()).toEqual(allowed);
  });

  it("applies a removal at once", async () => {
    const { a } = await twoOrganisations();
    const member = await addMember(a, "MEMBER");
    await systemDb.membership.deleteMany({ where: { userId: member.user.id } });
    expect(await loadActor(member.user, a.organisation.slug)).toBeNull();
  });
});
