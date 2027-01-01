// Sample data for a first look: one organisation with an owner and a member, and a second organisation.
import "dotenv/config";
import { systemDb } from "@/lib/db";
import { monthStart } from "@/server/usage";
import { createOrganisation, createUser } from "@/server/organisations";

const PASSWORD = "demo-password";

async function main() {
  if (await systemDb.user.findFirst()) {
    console.log("The database already has data, so no samples were added.");
    return;
  }
  const people = [];
  for (const name of ["Asha", "Ravi", "Meera"]) {
    people.push(
      await createUser({ name, email: `${name.toLowerCase()}@example.com`, password: PASSWORD }),
    );
  }
  const [asha, ravi, meera] = people as [typeof people[0], typeof people[0], typeof people[0]];

  const shop = await createOrganisation(asha, "Chai Cart");
  await systemDb.membership.create({
    data: { organisationId: shop.id, userId: ravi.id, role: "MEMBER" },
  });
  const samples = [
    ["BUG", "Nisha", "The order total shows twice on my phone."],
    ["IDEA", "Karthik", "Let me save my usual order and repeat it in one tap."],
    ["PRAISE", "Farah", "Delivery was quicker than the app said it would be."],
  ] as const;
  for (const [kind, customer, message] of samples) {
    await systemDb.feedback.create({
      data: { organisationId: shop.id, kind, customer, message, authorId: asha.id, authorName: asha.name },
    });
  }
  await systemDb.usageCounter.create({
    data: {
      organisationId: shop.id,
      metric: "feedback",
      periodStart: monthStart(),
      count: samples.length,
    },
  });

  // A second tenant, to show that neither can see the other.
  await createOrganisation(meera, "Book Nook");

  console.log(`\nSample accounts, all with the password ${PASSWORD}:`);
  console.log("  asha@example.com   owner of Chai Cart");
  console.log("  ravi@example.com   member of Chai Cart");
  console.log("  meera@example.com  owner of Book Nook\n");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => systemDb.$disconnect());
