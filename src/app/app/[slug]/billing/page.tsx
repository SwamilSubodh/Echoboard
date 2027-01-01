import { cancelPlanAction } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { CheckoutButton } from "@/components/checkout-button";
import { DemoPeriodControls } from "@/components/demo-checkout";
import { PlanFacts } from "@/components/plan-facts";
import { WaitForWebhook } from "@/components/wait-for-webhook";
import { isUpgrade, PLAN_ORDER, PLANS, rupees } from "@/config/plans";
import { isDemoGateway } from "@/gateway";
import { formatDate } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requireActor } from "@/lib/tenant";
import { getBilling, isEnding } from "@/server/billing";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ waiting?: string }>;
};

export default async function BillingPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const actor = await requireActor(slug);
  const { current, scheduled, payments } = await getBilling(actor);
  const mayManage = can(actor.role, "billing:manage");
  const ending = current !== null && isEnding(current);
  const periodEnd = current?.currentPeriodEnd ? formatDate(current.currentPeriodEnd) : "";
  const plan = PLANS[actor.plan];

  let status = "No payment needed.";
  if (current?.status === "PAST_DUE") status = "Your last payment failed. We’re retrying it, and your plan keeps working for now.";
  else if (scheduled) status = `Changes to ${PLANS[scheduled.plan].name} on ${periodEnd}.`;
  else if (ending) status = `Ends on ${periodEnd}, then moves to Free.`;
  else if (current) status = `Renews on ${periodEnd}.`;

  return (
    <>
      <h1>Billing</h1>
      {(await searchParams).waiting && <WaitForWebhook />}
      <section className="card flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-lg font-semibold">
            {plan.name}, {rupees(plan.pricePaise)} a month
          </p>
          <p className="mt-1 text-sm text-muted">{status}</p>
        </div>
        {mayManage && current && (!ending || scheduled) && (
          <ActionForm action={cancelPlanAction.bind(null, slug)} submit="Cancel plan" buttonClass="btn-danger" />
        )}
      </section>

      <section className="grid gap-4 lg:grid-cols-3" aria-label="Plans">
        {PLAN_ORDER.map((option) => {
          const isCurrent = option === actor.plan;
          const upgrade = isUpgrade(actor.plan, option);
          const needsRestart = isCurrent && ((ending && !scheduled) || current?.status === "PAST_DUE");
          const mayChoose =
            mayManage && option !== "FREE" && scheduled?.plan !== option && (!isCurrent || needsRestart);
          return (
            <div key={option} className={`card flex flex-col ${isCurrent ? "border-brand" : ""}`}>
              <h2>{PLANS[option].name}{isCurrent && <span className="tag ml-2">Current</span>}</h2>
              <p className="mt-1 text-sm">{rupees(PLANS[option].pricePaise)} a month</p>
              <div className="mb-5"><PlanFacts plan={option} /></div>
              {mayChoose && (
                <div className="mt-auto">
                  <CheckoutButton
                    slug={slug}
                    plan={option}
                    quiet={!upgrade}
                    label={needsRestart ? "Subscribe again" : upgrade ? "Upgrade" : "Downgrade"}
                    user={{ name: actor.user.name, email: actor.user.email }}
                    razorpayKey={isDemoGateway() ? null : (process.env.RAZORPAY_KEY_ID ?? "")}
                  />
                  <p className="mt-2 text-xs text-muted">
                    {upgrade || current?.status !== "ACTIVE"
                      ? "Starts a new month today."
                      : `Starts on ${periodEnd}.`}
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </section>
      {!mayManage && <p className="text-sm text-muted">Only an owner can change the plan.</p>}

      {payments.length > 0 && (
        <section>
          <h2 className="mb-3">Payments</h2>
          <ul className="card divide-y divide-line p-0 text-sm">
            {payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-4 px-4 py-3">
                <div>
                  <p>{formatDate(p.paidAt)}, {PLANS[p.plan].name}</p>
                  <p className="font-mono text-xs break-all text-muted">{p.gatewayPaymentId}</p>
                </div>
                <span className="tabular-nums">{rupees(p.amountPaise)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {mayManage && isDemoGateway() && (current || scheduled) && <DemoPeriodControls slug={slug} />}
    </>
  );
}
