import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://postgres:password@localhost:5433/echoboard_test";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    globalSetup: "tests/database.ts",
    testTimeout: 20_000,
    env: {
      DATABASE_URL: TEST_DATABASE_URL,
      NEXTAUTH_URL: "http://localhost:3000",
      INVITE_SECRET: "test-invite-secret",
      RAZORPAY_WEBHOOK_SECRET: "test-webhook-secret",
      RESEND_API_KEY: "",
    },
  },
});
