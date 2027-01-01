import { Meter } from "@/components/meter";
import { PLANS } from "@/config/plans";
import { formatDate, formatMonth } from "@/lib/format";
import { requireActor } from "@/lib/tenant";
import { getUsage, monthStart } from "@/server/usage";

export default async function UsagePage({ params }: { params: Promise<{ slug: string }> }) {
  const actor = await requireActor((await params).slug);
  const { used, limit, members, memberLimit, history } = await getUsage(actor);
  const now = new Date();
  const resets = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return (
    <>
      <h1>Usage</h1>
      <section className="card space-y-6">
        <div>
          <Meter label={`Feedback entries in ${formatMonth(monthStart())}`} used={used} limit={limit} />
          <p className="mt-2 text-sm text-muted">
            {Math.max(0, limit - used).toLocaleString("en-IN")} left on {PLANS[actor.plan].name}. Resets on {formatDate(resets)}.
          </p>
        </div>
        <Meter label="Members" used={members} limit={memberLimit} />
      </section>
      {history.length > 0 && (
        <section>
          <h2 className="mb-3">Feedback entries by month</h2>
          <table className="card block p-0 text-sm">
            <tbody className="block divide-y divide-line">
              {history.map((h) => (
                <tr key={h.id} className="flex justify-between px-4 py-3">
                  <th scope="row" className="font-normal">{formatMonth(h.periodStart)}</th>
                  <td className="tabular-nums">{h.count.toLocaleString("en-IN")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
