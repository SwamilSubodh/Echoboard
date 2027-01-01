"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Reloads the page's data until the webhook has arrived, for up to a minute. */
export function WaitForWebhook() {
  const router = useRouter();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (tries >= 20) return;
    const timer = setTimeout(() => {
      router.refresh();
      setTries(tries + 1);
    }, 3000);
    return () => clearTimeout(timer);
  }, [router, tries]);
  return (
    <p role="status" className="rounded-md bg-brand-soft px-4 py-3 text-sm">
      {tries < 20
        ? "Waiting for the payment gateway to confirm. Your plan updates here once it does."
        : "The confirmation is taking longer than usual. Your plan will update when it arrives."}
    </p>
  );
}
