"use client";

import { type ReactNode, useActionState } from "react";
import type { FormState } from "@/app/actions";

type Props = {
  action: (previous: FormState, data: FormData) => Promise<FormState>;
  submit: string;
  buttonClass?: string;
  className?: string;
  children?: ReactNode;
};

/** A form that runs a server action and shows its message or error below. */
export function ActionForm({ action, submit, buttonClass = "btn", className, children }: Props) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form action={run} className={className}>
      {children}
      <button className={buttonClass} disabled={pending}>
        {pending ? "Working…" : submit}
      </button>
      {state.error && (
        <p role="alert" className="basis-full text-sm text-danger">{state.error}</p>
      )}
      {state.message && (
        <p role="status" className="basis-full text-sm break-words text-brand">{state.message}</p>
      )}
    </form>
  );
}
