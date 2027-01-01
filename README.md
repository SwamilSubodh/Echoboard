# Echoboard

A multi-tenant SaaS app. Companies sign up, invite their team, log customer feedback together and pay for a monthly plan.

Next.js (App Router), TypeScript, PostgreSQL, Prisma, NextAuth, Razorpay, Resend

![Billing page during a downgrade](docs/billing.png)

## What it does

- **Organisations:** each company's data is separated by PostgreSQL row-level security.
- **Roles:** owner, admin and member, all decided in one permissions file.
- **Invites:** signed links that expire after 7 days and work once.
- **Plans:** Free, Pro and Team, with limits and features set in one config file.
- **Billing:** Razorpay subscriptions, driven by signed webhooks that are safe to receive more than once.
- **Usage limits:** a warning at 80% of the month's entries and a stop at 100%.
- **Audit log:** an append-only record of invites, role changes, payments and plan changes.

## Run it

You need [Node.js](https://nodejs.org) 22.12 or newer. The database comes with the project.

```sh
npm install
npm run local
```

Open http://localhost:3000 and log in as `asha@example.com` with the password `demo-password`. Payments use a built-in demo gateway, and emails appear on the Emails page.

Run the tests with `npm test`. They use a separate database.

## How it fits together

| To see how this works | Open |
| --- | --- |
| Tenant isolation | `src/lib/db.ts` and `prisma/migrations/20270101000001_tenant_isolation` |
| Who may do what | `src/lib/permissions.ts` |
| What each plan unlocks | `src/config/plans.ts` |
| Handling a payment event | `src/server/webhook.ts` |
| Upgrades, downgrades and cancellation | `src/server/billing.ts` |
| Counting usage | `src/server/usage.ts` |
| Invites | `src/server/members.ts` |
| The tables | `prisma/schema.prisma` |

![One payment event delivered three times](docs/webhook.png)

## Put it online

1. Push the project to GitHub.
2. Create four secrets. This prints them, ready to paste:
   ```sh
   for n in NEXTAUTH_SECRET INVITE_SECRET CRON_SECRET RAZORPAY_WEBHOOK_SECRET; do echo "$n=$(openssl rand -hex 32)"; done
   ```
3. Import the repository at [Vercel](https://vercel.com/new), paste the secrets under Environment Variables and deploy. Only the home page works so far.
4. Open the project's Storage tab, create a Neon database and connect it to the project. That sets `DATABASE_URL` and `DATABASE_URL_UNPOOLED`.
5. Redeploy. Each deployment updates the tables before it builds.

It runs with the demo gateway until you connect Razorpay.

### Connect Razorpay (test mode)

1. In the Razorpay Dashboard, switch to test mode and create API keys.
2. Create two monthly plans, ₹499 and ₹1,499, and copy their ids.
3. Add a webhook to `https://<your address>/api/webhooks/razorpay` with these events: `subscription.authenticated`, `activated`, `charged`, `pending`, `halted`, `cancelled` and `completed`. Its secret goes in `RAZORPAY_WEBHOOK_SECRET`.
4. Fill in the other `RAZORPAY_` settings, set `PAYMENT_GATEWAY` to `razorpay` and deploy again.

### Connect Resend

Set `RESEND_API_KEY`. Until you verify a domain, Resend only delivers to your own address.

## Known limits

- Email addresses aren't verified at sign-up, and there is no password reset.
- Login attempts aren't rate limited.
- An upgrade starts a new month right away, with no credit for the days left on the old plan.

## Credits

The project idea comes from The Resume Project Vault 2026 by pratham.codes. Built with help from Claude.
