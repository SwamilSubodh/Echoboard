import type { Metadata } from "next";
import Link from "next/link";
import { createOrganisationAction } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { NarrowPage } from "@/components/narrow-page";
import { SignOut } from "@/components/sign-out";
import { requireUser } from "@/lib/auth";
import { listOrganisations } from "@/server/organisations";

export const metadata: Metadata = { title: "Your organisations" };

export default async function OrganisationsPage() {
  const user = await requireUser();
  const memberships = await listOrganisations(user.id);
  return (
    <NarrowPage title={memberships.length ? "Your organisations" : "Name your organisation"}>
      {memberships.length > 0 && (
        <>
          <ul className="card divide-y divide-line p-0">
            {memberships.map(({ id, role, organisation }) => (
              <li key={id}>
                <Link
                  href={`/app/${organisation.slug}`}
                  className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-paper"
                >
                  <span className="font-medium">{organisation.name}</span>
                  <span className="tag">{role.toLowerCase()}</span>
                </Link>
              </li>
            ))}
          </ul>
          <h2 className="mt-10 mb-3">Create another</h2>
        </>
      )}
      <ActionForm action={createOrganisationAction} submit="Create" className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1">
          <label className="label" htmlFor="name">Company or team name</label>
          <input id="name" name="name" className="field" required maxLength={60} />
        </div>
      </ActionForm>
      <p className="mt-10 mb-2 text-sm text-muted">Logged in as {user.email}</p>
      <SignOut />
    </NarrowPage>
  );
}
