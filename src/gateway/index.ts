import type { Plan } from "@/generated/prisma/enums";
import { demoGateway } from "./demo";
import { razorpayGateway } from "./razorpay";

/** What the app needs from a payment gateway. */
export type Gateway = {
  /** Opens a subscription and returns its id. Nothing is charged until the customer pays. */
  createSubscription(input: {
    organisationId: string;
    plan: Plan;
    startsAt: Date | null;
  }): Promise<string>;
  cancel(gatewayId: string, when: "NOW" | "AT_PERIOD_END"): Promise<void>;
};

export const isDemoGateway = () => process.env.PAYMENT_GATEWAY !== "razorpay";

export const getGateway = (): Gateway => (isDemoGateway() ? demoGateway : razorpayGateway);
