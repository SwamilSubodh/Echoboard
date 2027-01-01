// Vercel runs this for each deployment: update the tables, then build.
import { execSync } from "node:child_process";

const run = (command) => execSync(command, { stdio: "inherit" });

if (process.env.DATABASE_URL) {
  run("npx prisma migrate deploy");
} else {
  // A new project gets its database after the first deployment.
  console.warn("No DATABASE_URL yet. Connect a database in Vercel, then redeploy.");
}
run("npm run build");
