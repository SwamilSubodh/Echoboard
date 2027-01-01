import Link from "next/link";
import { notFound } from "next/navigation";
import { hasFeature } from "@/config/plans";
import { withTenant } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requireActor } from "@/lib/tenant";

export default async function AuditPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const actor = await requireActor(slug);
  if (!can(actor.role, "audit:view")) notFound();
  if (!hasFeature(actor.plan, "auditLog")) {
    return (
      <>
        <h1>Audit log</h1>
        <p className="card">
          The audit log comes with the Team plan. It’s already being recorded, so you’ll see past
          changes as soon as you upgrade.{" "}
          <Link href={`/app/${slug}/billing`} className="text-brand underline">See plans</Link>
        </p>
      </>
    );
  }
  const entries = await withTenant(actor.organisation.id, (tx) =>
    tx.auditLog.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 200 }),
  );
  return (
    <>
      <h1>Audit log</h1>
      <ol className="card divide-y divide-line p-0 text-sm">
        {entries.map((e) => (
          <li key={e.id} className="grid gap-x-6 gap-y-1 px-4 py-3 sm:grid-cols-[12rem_1fr]">
            <time dateTime={e.createdAt.toISOString()} className="text-muted">{formatDateTime(e.createdAt)}</time>
            <div className="min-w-0">
              <p className="break-words"><span className="font-mono text-xs">{e.action}</span> {e.detail}</p>
              <p className="break-words text-muted">{e.actor}</p>
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}
