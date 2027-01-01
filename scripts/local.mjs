// One command to run everything: database, tables, sample data and the app.
import { spawn, spawnSync } from "node:child_process";
import "./setup.mjs";
import { ensureDatabase, startDatabase } from "./database.mjs";

process.loadEnvFile(".env");
const run = (command) => {
  const { status } = spawnSync(command, { stdio: "inherit", shell: true });
  if (status !== 0) throw new Error(`"${command}" failed`);
};

const database = await startDatabase(process.env.DATABASE_URL);
let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  await database?.stop();
  process.exit(code);
}

try {
  if (database) await ensureDatabase(database, new URL(process.env.DATABASE_URL).pathname.slice(1));
  run("npx prisma migrate deploy");
  run("npx tsx prisma/seed.ts");
  const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev"], { stdio: "inherit" });
  app.on("exit", (code) => stop(code ?? 0));
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => app.kill(signal));
} catch (error) {
  console.error(error.message);
  await stop(1);
}
