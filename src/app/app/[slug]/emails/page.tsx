import { notFound } from "next/navigation";
import { withTenant } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requireActor } from "@/lib/tenant";
import { emailsStayInApp } from "@/server/email";

/** Shows emails that would have been sent. Only exists while no email service is set up. */
export default async function EmailsPage({ params }: { params: Promise<{ slug: string }> }) {
  const actor = await requireActor((await params).slug);
  if (!emailsStayInApp() || !can(actor.role, "emails:view")) notFound();
  const emails = await withTenant(actor.organisation.id, (tx) =>
    tx.email.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50 }),
  );
  return (
    <>
      <h1>Emails</h1>
      <p className="text-sm text-muted">
        No email service is connected, so emails are kept here instead of being sent.
      </p>
      {emails.length === 0 && <p className="py-8 text-center text-muted">No emails yet.</p>}
      <ul className="space-y-3">
        {emails.map((e) => (
          <li key={e.id} className="card">
            <h2>{e.subject}</h2>
            <p className="text-sm break-words text-muted">To {e.to}, {formatDateTime(e.createdAt)}</p>
            <p className="mt-3 text-sm [overflow-wrap:anywhere] whitespace-pre-line">{e.body}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
