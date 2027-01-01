import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/logo";
import { NavLinks } from "@/components/nav-links";
import { SignOut } from "@/components/sign-out";
import { PLANS, softLimitOf } from "@/config/plans";
import { can } from "@/lib/permissions";
import { requireActor } from "@/lib/tenant";
import { emailsStayInApp } from "@/server/email";
import { getUsage } from "@/server/usage";

type Props = { children: ReactNode; params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { organisation } = await requireActor((await params).slug);
  return { title: organisation.name };
}

export default async function OrganisationLayout({ children, params }: Props) {
  const actor = await requireActor((await params).slug);
  const { organisation, role, plan, user } = actor;
  const { used, limit } = await getUsage(actor);
  const base = `/app/${organisation.slug}`;
  const links = [
    { href: base, label: "Feedback" },
    { href: `${base}/members`, label: "Members" },
    { href: `${base}/usage`, label: "Usage" },
    { href: `${base}/billing`, label: "Billing" },
    ...(can(role, "audit:view") ? [{ href: `${base}/audit`, label: "Audit log" }] : []),
    ...(can(role, "emails:view") && emailsStayInApp()
      ? [{ href: `${base}/emails`, label: "Emails" }]
      : []),
    { href: `${base}/settings`, label: "Settings" },
  ];
  return (
    <div className="mx-auto max-w-6xl px-4 md:grid md:grid-cols-[13rem_minmax(0,1fr)] md:gap-10 md:px-6">
      <aside className="pt-5 md:sticky md:top-0 md:flex md:h-screen md:flex-col md:pb-6">
        <div className="flex items-center justify-between">
          <Logo href="/app" />
          <span className="md:hidden"><SignOut /></span>
        </div>
        <div className="mt-4 mb-3 md:mt-8 md:px-3">
          <p className="font-medium break-words">{organisation.name}</p>
          <p className="text-sm text-muted">{PLANS[plan].name} plan, {role.toLowerCase()}</p>
        </div>
        <NavLinks links={links} />
        <div className="mt-auto hidden px-3 md:block">
          <p className="mb-1 truncate text-sm">{user.name}</p>
          <SignOut />
        </div>
      </aside>
      <main className="min-w-0 space-y-6 py-6 md:py-8">
        {used >= softLimitOf(limit) && (
          <p className={`rounded-md px-4 py-3 text-sm ${used >= limit ? "bg-danger-soft text-danger" : "bg-warn-soft text-warn"}`}>
            {used >= limit
              ? `You’ve used all ${limit} entries for this month. `
              : `You’ve used ${used} of ${limit} entries this month. `}
            <Link href={`${base}/billing`} className="underline">See plans</Link>
          </p>
        )}
        {children}
      </main>
    </div>
  );
}
