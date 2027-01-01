import {
  addFeedbackAction,
  deleteFeedbackAction,
  setFeedbackDoneAction,
} from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { hasFeature } from "@/config/plans";
import { formatDate } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requireActor } from "@/lib/tenant";
import { listFeedback } from "@/server/feedback";

const KINDS = { IDEA: "Idea", BUG: "Bug", PRAISE: "Praise" } as const;

export default async function FeedbackPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const actor = await requireActor(slug);
  const feedback = await listFeedback(actor);
  const mayExport = can(actor.role, "feedback:export") && hasFeature(actor.plan, "csvExport");
  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <h1>Feedback</h1>
        {mayExport && (
          <a href={`/app/${slug}/export`} className="btn-quiet">Export CSV</a>
        )}
      </div>

      <ActionForm action={addFeedbackAction.bind(null, slug)} submit="Add feedback" className="card space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="customer">Customer</label>
            <input id="customer" name="customer" className="field" required maxLength={80} />
          </div>
          <div>
            <label className="label" htmlFor="kind">Kind</label>
            <select id="kind" name="kind" className="field">
              {Object.entries(KINDS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="message">What they said</label>
          <textarea id="message" name="message" rows={3} className="field" required maxLength={1000} />
        </div>
      </ActionForm>

      {feedback.length === 0 ? (
        <p className="py-8 text-center text-muted">No feedback yet. Add the first thing a customer told you.</p>
      ) : (
        <ul className="card divide-y divide-line p-0">
          {feedback.map((f) => (
            <li key={f.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 p-4">
              <div className="min-w-0 flex-1 basis-64">
                <p className={`break-words ${f.done ? "text-muted line-through" : ""}`}>{f.message}</p>
                <p className="mt-2 flex flex-wrap items-center gap-x-2 text-sm text-muted">
                  <span className="tag">{KINDS[f.kind]}</span>
                  {f.customer}, added by {f.authorName} on {formatDate(f.createdAt)}
                </p>
              </div>
              <div className="flex gap-2">
                <ActionForm
                  action={setFeedbackDoneAction.bind(null, slug, f.id, !f.done)}
                  submit={f.done ? "Reopen" : "Mark done"}
                  buttonClass="btn-quiet"
                />
                {can(actor.role, "feedback:delete") && (
                  <ActionForm action={deleteFeedbackAction.bind(null, slug, f.id)} submit="Delete" buttonClass="btn-danger" />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
