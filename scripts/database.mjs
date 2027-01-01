// Runs a real PostgreSQL from node_modules, with its data in .data/. Nothing to install.
import { existsSync } from "node:fs";
import EmbeddedPostgres from "embedded-postgres";

/** Starts the local database in DATABASE_URL. Returns null if that address isn't ours. */
export async function startDatabase(connectionString, databaseDir = ".data/postgres") {
  const url = new URL(connectionString);
  if (url.hostname !== "localhost" || url.port !== "5433") return null;
  const postgres = new EmbeddedPostgres({
    databaseDir,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    port: Number(url.port),
    persistent: true,
    createPostgresUser: process.getuid?.() === 0,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => {},
    onError: (message) => message && console.error(String(message)),
  });
  if (!existsSync(`${databaseDir}/PG_VERSION`)) await postgres.initialise();
  await postgres.start();
  return postgres;
}

export async function ensureDatabase(postgres, name) {
  const client = postgres.getPgClient();
  await client.connect();
  const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  await client.end();
  if (!rowCount) await postgres.createDatabase(name);
}
