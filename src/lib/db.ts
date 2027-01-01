import { PrismaPg } from "@prisma/adapter-pg";
import { type Prisma, PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * Full access, with no tenant filter. Only use it where no organisation is known
 * yet: signing in, listing a person's organisations, and handling webhooks.
 * tests/isolation.test.ts fails if any other file imports it.
 */
export const systemDb =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = systemDb;

export type Tx = Prisma.TransactionClient;

/**
 * Runs `work` in a transaction that can only see one organisation's rows.
 *
 * The transaction switches to the app_tenant role and records the organisation id.
 * PostgreSQL then applies the row-level security policies to every query inside.
 * Both settings are local to the transaction, so they never leak to the next
 * request that reuses the connection.
 */
export async function withTenant<T>(
  organisationId: string,
  work: (tx: Tx) => Promise<T>,
): Promise<T> {
  if (!organisationId) throw new Error("withTenant needs an organisation id");
  return systemDb.$transaction(
    async (tx) => {
      await tx.$queryRaw`
        SELECT set_config('app.organisation_id', ${organisationId}, true),
               set_config('role', 'app_tenant', true)`;
      return work(tx);
    },
    { timeout: 15_000 },
  );
}

/** Makes other transactions that lock the same organisation wait for this one. */
export async function lockOrganisation(tx: Tx, organisationId: string) {
  await tx.$queryRaw`SELECT 1 FROM "Organisation" WHERE "id" = ${organisationId} FOR UPDATE`;
}
