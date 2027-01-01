import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DemoCheckout } from "@/components/demo-checkout";
import { NarrowPage } from "@/components/narrow-page";
import { PLANS, rupees } from "@/config/plans";
import { isDemoGateway } from "@/gateway";
import { withTenant } from "@/lib/db";
import { can } from "@/lib/permissions";
import { requireActor } from "@/lib/tenant";

export const metadata: Metadata = { title: "Demo checkout" };

type Props = { params: Promise<{ gatewayId: string }>; searchParams: Promise<{ org?: string }> };

export default async function DemoPayPage({ params, searchParams }: Props) {
  const { gatewayId } = await params;
  const actor = await requireActor((await searchParams).org ?? "");
  const subscription = await withTenant(actor.organisation.id, (tx) =>
    tx.subscription.findUnique({ where: { gatewayId } }),
  );
  if (!isDemoGateway() || !subscription || !can(actor.role, "billing:manage")) notFound();
  const plan = PLANS[subscription.plan];
  return (
    <NarrowPage title="Demo checkout">
      <p className="mb-5 rounded-md bg-warn-soft px-3 py-2 text-sm text-warn">
        This page stands in for Razorpay. No money moves.
      </p>
      <dl className="card mb-5 grid grid-cols-2 gap-y-2 text-sm">
        <dt className="text-muted">Organisation</dt>
        <dd className="text-right">{actor.organisation.name}</dd>
        <dt className="text-muted">Plan</dt>
        <dd className="text-right">{plan.name}</dd>
        <dt className="text-muted">To pay today</dt>
        <dd className="text-right font-semibold">
          {rupees(subscription.startsAt ? 0 : plan.pricePaise)}
        </dd>
        {subscription.startsAt && (
          <>
            <dt className="text-muted">Then monthly</dt>
            <dd className="text-right">{rupees(plan.pricePaise)}</dd>
          </>
        )}
      </dl>
      <DemoCheckout
        slug={actor.organisation.slug}
        gatewayId={gatewayId}
        startsLater={subscription.startsAt !== null}
      />
    </NarrowPage>
  );
}
