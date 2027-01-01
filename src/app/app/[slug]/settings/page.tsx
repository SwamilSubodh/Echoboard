import { deleteOrganisationAction } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { can } from "@/lib/permissions";
import { requireActor } from "@/lib/tenant";

export default async function SettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { organisation, role, user } = await requireActor(slug);
  return (
    <>
      <h1>Settings</h1>
      <dl className="card grid gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
        <dt className="text-muted">Organisation</dt>
        <dd>{organisation.name}</dd>
        <dt className="text-muted">Your account</dt>
        <dd className="break-words">{user.email}</dd>
      </dl>
      {can(role, "organisation:delete") && (
        <section className="card">
          <h2>Delete this organisation</h2>
          <p className="mt-1 mb-4 text-sm text-muted">
            Everyone loses access and the paid plan is cancelled right away.
          </p>
          <ActionForm action={deleteOrganisationAction.bind(null, slug)} submit="Delete organisation" buttonClass="btn-danger" className="flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-1 basis-56">
              <label className="label" htmlFor="name">Type “{organisation.name}” to confirm</label>
              <input id="name" name="name" className="field" autoComplete="off" required />
            </div>
          </ActionForm>
        </section>
      )}
    </>
  );
}
