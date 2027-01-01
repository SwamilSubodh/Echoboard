import { execSync } from "node:child_process";
import type { TestProject } from "vitest/node";
import { ensureDatabase, startDatabase } from "../scripts/database.mjs";

/** Prepares a separate test database, and starts PostgreSQL if it isn't running. */
export default async function setup(project: TestProject) {
  const url = project.config.env.DATABASE_URL as string;
  const name = new URL(url).pathname.slice(1);
  if (!name.endsWith("_test")) throw new Error(`Refusing to test against "${name}"`);

  // Its own folder, so tests never touch the data that `npm run local` keeps. If that
  // is running, the port is taken, so borrow its server with a separate database.
  const postgres = await startDatabase(url, ".data/postgres-test").catch(() => null);
  if (postgres) await ensureDatabase(postgres, name);
  execSync("npx prisma migrate deploy", {
    env: { ...process.env, DATABASE_URL: url },
    stdio: "pipe",
  });
  return () => postgres?.stop();
}
