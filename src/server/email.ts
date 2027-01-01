import { Resend } from "resend";
import { systemDb, type Tx } from "@/lib/db";

type Message = { organisationId: string; to: string; subject: string; body: string };

export const emailsStayInApp = () => !process.env.RESEND_API_KEY;

/** Saves an email to send once the surrounding transaction has committed. */
export async function queueEmail(tx: Tx, message: Message) {
  await tx.email.create({ data: message });
}

export async function queueEmailToOwners(tx: Tx, message: Omit<Message, "to">) {
  const owners = await tx.membership.findMany({
    where: { organisationId: message.organisationId, role: "OWNER" },
    select: { user: { select: { email: true } } },
  });
  for (const { user } of owners) await queueEmail(tx, { ...message, to: user.email });
}

/** Sends what is waiting. A failed email stays in the queue for the next run. */
export async function sendQueuedEmails() {
  const waiting = await systemDb.email.findMany({
    where: { sentAt: null },
    orderBy: { createdAt: "asc" },
    take: 50,
  });
  for (const email of waiting) {
    try {
      if (!emailsStayInApp()) {
        const resend = new Resend(process.env.RESEND_API_KEY);
        const { error } = await resend.emails.send(
          {
            from: process.env.EMAIL_FROM ?? "Echoboard <onboarding@resend.dev>",
            to: email.to,
            subject: email.subject,
            text: email.body,
          },
          // If two runs pick up the same row, Resend still sends it only once.
          { idempotencyKey: email.id },
        );
        if (error) throw new Error(error.message);
      }
      await systemDb.email.update({ where: { id: email.id }, data: { sentAt: new Date() } });
    } catch (error) {
      console.error(`Email ${email.id} was not sent:`, error);
    }
  }
}
