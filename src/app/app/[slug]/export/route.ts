import { AppError } from "@/lib/errors";
import { requireActor } from "@/lib/tenant";
import { exportFeedback } from "@/server/feedback";

export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const actor = await requireActor((await params).slug);
  try {
    return new Response(await exportFeedback(actor), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="feedback.csv"',
      },
    });
  } catch (error) {
    if (error instanceof AppError) return new Response(error.message, { status: 403 });
    throw error;
  }
}
