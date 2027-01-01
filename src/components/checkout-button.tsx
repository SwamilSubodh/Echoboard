"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Plan } from "@/generated/prisma/enums";
import { startCheckoutAction } from "@/app/actions";

type RazorpayOptions = {
  key: string;
  subscription_id: string;
  name: string;
  description: string;
  prefill: { name: string; email: string };
  handler: () => void;
};

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => { open(): void };
  }
}

function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("checkout.js did not load"));
    document.head.append(script);
  });
}

type Props = {
  slug: string;
  plan: Plan;
  label: string;
  quiet?: boolean;
  user: { name: string; email: string };
  /** Razorpay's public key id, or null with the demo gateway. */
  razorpayKey: string | null;
};

export function CheckoutButton({ slug, plan, label, quiet, user, razorpayKey }: Props) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  const open = () =>
    start(async () => {
      setError(undefined);
      const { gatewayId, error } = await startCheckoutAction(slug, plan);
      if (!gatewayId) return setError(error ?? "Checkout didn’t open. Try again.");
      if (!razorpayKey) return router.push(`/demo-pay/${gatewayId}?org=${slug}`);
      try {
        await loadRazorpay();
      } catch {
        return setError("Razorpay didn’t load. Check your connection and try again.");
      }
      new window.Razorpay!({
        key: razorpayKey,
        subscription_id: gatewayId,
        name: "Echoboard",
        description: `${plan} plan`,
        prefill: user,
        // A browser can claim anything, so this grants nothing. It only opens the
        // page that waits for the webhook.
        handler: () => router.push(`/app/${slug}/billing?waiting=1`),
      }).open();
    });

  return (
    <div>
      <button className={`${quiet ? "btn-quiet" : "btn"} w-full`} disabled={pending} onClick={open}>
        {pending ? "Opening…" : label}
      </button>
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    </div>
  );
}
