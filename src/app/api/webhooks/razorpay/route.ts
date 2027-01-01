import { after } from "next/server";
import { runPendingWork } from "@/server/billing";
import { handleWebhook } from "@/server/webhook";

/** An error thrown here becomes a 500, which makes the gateway deliver the event again. */
export async function POST(request: Request) {
  const { status, result } = await handleWebhook(
    await request.text(),
    request.headers.get("x-razorpay-signature"),
    request.headers.get("x-razorpay-event-id"),
  );
  // Emails and cancellations wait until after the reply. Razorpay allows 5 seconds.
  if (status === 200) after(runPendingWork);
  return Response.json({ result }, { status });
}
