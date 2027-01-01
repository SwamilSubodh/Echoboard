import { env } from "@/lib/env";
import { isValidSignature, sign } from "@/lib/signing";
import { runPendingWork } from "@/server/billing";

/** Vercel calls this once a day, with the secret, to retry whatever failed. */
export async function GET(request: Request) {
  const secret = env("CRON_SECRET");
  const given = request.headers.get("authorization") ?? "";
  // Signing both sides gives equal lengths for the constant-time comparison.
  if (!isValidSignature(given, sign(`Bearer ${secret}`, secret), secret)) {
    return Response.json({ error: "unauthorised" }, { status: 401 });
  }
  await runPendingWork();
  return Response.json({ ok: true });
}
