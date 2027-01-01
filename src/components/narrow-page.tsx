import type { ReactNode } from "react";
import { Logo } from "./logo";

/** A single centred column, for pages outside an organisation. */
export function NarrowPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto max-w-sm px-5 py-14">
      <Logo />
      <h1 className="mt-10 mb-6">{title}</h1>
      {children}
    </main>
  );
}
