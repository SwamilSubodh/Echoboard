import Link from "next/link";
import { Logo } from "@/components/logo";
import { PlanFacts } from "@/components/plan-facts";
import { PLAN_ORDER, PLANS, rupees } from "@/config/plans";

export default function Home() {
  return (
    <div className="mx-auto max-w-5xl px-5">
      <header className="flex items-center justify-between py-5">
        <Logo />
        <nav className="flex items-center gap-4 text-sm">
          <Link href="/login" className="hover:underline">Log in</Link>
          <Link href="/signup" className="btn">Sign up</Link>
        </nav>
      </header>
      <main>
        <section className="max-w-2xl py-16 sm:py-24">
          <h1 className="text-4xl leading-tight sm:text-5xl">
            One place for everything your customers tell you
          </h1>
          <p className="mt-5 text-lg text-muted">
            Calls, emails and chats all hold feedback that gets lost. Echoboard gives your team a
            shared board to log it, sort it and mark what’s done.
          </p>
          <Link href="/signup" className="btn mt-8">Create your board</Link>
        </section>
        <section className="border-t border-line py-14" aria-labelledby="pricing">
          <h2 id="pricing" className="text-2xl tracking-tight">Pricing</h2>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {PLAN_ORDER.map((plan) => (
              <div key={plan} className="card">
                <h3 className="font-semibold">{PLANS[plan].name}</h3>
                <p className="mt-1 text-2xl font-semibold">
                  {rupees(PLANS[plan].pricePaise)}
                  <span className="text-sm font-normal text-muted"> a month</span>
                </p>
                <PlanFacts plan={plan} />
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
