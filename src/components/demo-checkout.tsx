"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { endDemoPeriod, payDemoCheckout } from "@/app/demo-pay/actions";
import type { Delivery } from "@/gateway/demo";

function DeliveryLog({ log }: { log: Delivery[] }) {
  return (
    <div className="mt-4" role="status">
      <p className="text-sm font-medium">What the webhook answered</p>
      <ol className="mt-2 space-y-1 rounded-md bg-ink p-3 font-mono text-xs text-white">
        {log.map((d, i) => (
          <li key={i} className="flex flex-wrap justify-between gap-x-4">
            <span>{d.event}</span>
            <span className={d.result.includes("processed") ? "text-emerald-300" : "text-amber-200"}>
              {d.result}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

type CheckoutProps = { slug: string; gatewayId: string; startsLater: boolean };

export function DemoCheckout({ slug, gatewayId, startsLater }: CheckoutProps) {
  const [log, setLog] = useState<Delivery[]>();
  const [pending, start] = useTransition();
  const pay = (deliveries: 1 | 3) =>
    start(async () => setLog(await payDemoCheckout(slug, gatewayId, deliveries)));
  return (
    <>
      {!log && (
        <div className="space-y-2">
          <button className="btn w-full" disabled={pending} onClick={() => pay(1)}>
            {startsLater ? "Approve" : "Pay"}
          </button>
          {!startsLater && (
            <button className="btn-quiet w-full" disabled={pending} onClick={() => pay(3)}>
              Pay, and deliver the webhook 3 times
            </button>
          )}
        </div>
      )}
      {log && <DeliveryLog log={log} />}
      <Link href={`/app/${slug}/billing`} className="mt-4 inline-block text-sm text-brand underline">
        Back to billing
      </Link>
    </>
  );
}

export function DemoPeriodControls({ slug }: { slug: string }) {
  const [log, setLog] = useState<Delivery[]>();
  const [pending, start] = useTransition();
  const end = (cardWorks: boolean) =>
    start(async () => setLog(await endDemoPeriod(slug, cardWorks)));
  return (
    <section className="rounded-lg border border-dashed border-warn/50 p-5">
      <h2>Demo controls</h2>
      <p className="mt-1 text-sm text-muted">
        Skip to the end of the billing period, as the gateway would reach it.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn-quiet" disabled={pending} onClick={() => end(true)}>
          End period, card works
        </button>
        <button className="btn-quiet" disabled={pending} onClick={() => end(false)}>
          End period, card fails
        </button>
      </div>
      {log && <DeliveryLog log={log} />}
    </section>
  );
}
