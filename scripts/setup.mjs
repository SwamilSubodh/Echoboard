// Creates .env with random secrets. Safe to run again: it never overwrites one.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

if (existsSync(".env")) {
  console.log(".env already exists, leaving it as it is.");
} else {
  const example = readFileSync(".env.example", "utf8");
  writeFileSync(".env", example.replace(/replace-me/g, () => randomBytes(32).toString("hex")));
  console.log("Created .env with fresh secrets.");
}
