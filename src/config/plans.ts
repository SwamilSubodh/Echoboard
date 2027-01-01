import type { Plan } from "@/generated/prisma/enums";

/** What each plan costs and unlocks. This file is the only place that says so. */
export const PLANS = {
  FREE: {
    name: "Free",
    pricePaise: 0,
    members: 2,
    feedbackPerMonth: 20,
    csvExport: false,
    auditLog: false,
  },
  PRO: {
    name: "Pro",
    pricePaise: 499_00,
    members: 10,
    feedbackPerMonth: 500,
    csvExport: true,
    auditLog: false,
  },
  TEAM: {
    name: "Team",
    pricePaise: 1499_00,
    members: 50,
    feedbackPerMonth: 5000,
    csvExport: true,
    auditLog: true,
  },
} as const satisfies Record<Plan, unknown>;

export type Feature = "csvExport" | "auditLog";

/** Cheapest first. Used to tell an upgrade from a downgrade. */
export const PLAN_ORDER: Plan[] = ["FREE", "PRO", "TEAM"];

/** Show a warning at this share of the monthly limit. */
export const SOFT_LIMIT = 0.8;

export const softLimitOf = (limit: number) => Math.ceil(limit * SOFT_LIMIT);

export const isUpgrade = (from: Plan, to: Plan) =>
  PLAN_ORDER.indexOf(to) > PLAN_ORDER.indexOf(from);

export const hasFeature = (plan: Plan, feature: Feature): boolean => PLANS[plan][feature];

export const rupees = (paise: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: paise % 100 ? 2 : 0,
  }).format(paise / 100);
