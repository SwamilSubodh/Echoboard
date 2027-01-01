import type { Plan } from "@/generated/prisma/enums";
import { PLANS } from "@/config/plans";

/** The plan's limits and features in words, taken from the plan config. */
export function PlanFacts({ plan }: { plan: Plan }) {
  const p = PLANS[plan];
  const facts = [
    `${p.members} members`,
    `${p.feedbackPerMonth.toLocaleString("en-IN")} feedback entries a month`,
    p.csvExport && "CSV export",
    p.auditLog && "Audit log",
  ].filter((fact) => fact !== false);
  return (
    <ul className="mt-4 space-y-1.5 text-sm text-muted">
      {facts.map((fact) => (
        <li key={fact}>{fact}</li>
      ))}
    </ul>
  );
}
