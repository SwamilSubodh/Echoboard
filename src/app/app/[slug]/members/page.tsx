import type { Role } from "@/generated/prisma/enums";
import {
  changeRoleAction,
  inviteAction,
  removeMemberAction,
  revokeInviteAction,
} from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { formatDate } from "@/lib/format";
import { can, canManageRole } from "@/lib/permissions";
import { requireActor } from "@/lib/tenant";
import { inviteLink, listMembers } from "@/server/members";

const ROLES: Record<Role, string> = { MEMBER: "Member", ADMIN: "Admin", OWNER: "Owner" };

function RoleOptions({ roles }: { roles: Role[] }) {
  return roles.map((role) => <option key={role} value={role}>{ROLES[role]}</option>);
}

export default async function MembersPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const actor = await requireActor(slug);
  const { members, invites } = await listMembers(actor);
  const mayManage = can(actor.role, "members:manage");
  const assignable = (["MEMBER", "ADMIN", "OWNER"] as const).filter((r) => canManageRole(actor.role, r));
  return (
    <>
      <h1>Members</h1>
      {mayManage && (
        <ActionForm action={inviteAction.bind(null, slug)} submit="Send invite" className="card flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1 basis-56">
            <label className="label" htmlFor="email">Invite by email</label>
            <input id="email" name="email" type="email" className="field" required />
          </div>
          <div>
            <label className="label" htmlFor="role">Role</label>
            <select id="role" name="role" className="field">
              <RoleOptions roles={assignable.filter((r) => r !== "OWNER")} />
            </select>
          </div>
        </ActionForm>
      )}

      <ul className="card divide-y divide-line p-0">
        {members.map((m) => {
          const isMe = m.userId === actor.user.id;
          const mayEdit = mayManage && canManageRole(actor.role, m.role);
          return (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className="font-medium">{m.user.name}{isMe && " (you)"}</p>
                <p className="text-sm break-words text-muted">{m.user.email}</p>
              </div>
              <div className="flex flex-wrap items-start gap-2">
                {mayEdit && actor.role === "OWNER" ? (
                  <ActionForm action={changeRoleAction.bind(null, slug, m.id)} submit="Save" buttonClass="btn-quiet" className="flex flex-wrap gap-2">
                    {/* The key resets the menu once a new role is saved. */}
                    <select key={m.role} name="role" defaultValue={m.role} aria-label={`Role of ${m.user.name}`} className="field w-auto">
                      <RoleOptions roles={assignable} />
                    </select>
                  </ActionForm>
                ) : (
                  <span className="tag self-center">{ROLES[m.role]}</span>
                )}
                {(mayEdit || isMe) && (
                  <ActionForm action={removeMemberAction.bind(null, slug, m.id)} submit={isMe ? "Leave" : "Remove"} buttonClass="btn-danger" />
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {mayManage && invites.length > 0 && (
        <section>
          <h2 className="mb-3">Open invites</h2>
          <ul className="card divide-y divide-line p-0">
            {invites.map((invite) => (
              <li key={invite.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0 flex-1 basis-64">
                  <p className="break-words">{invite.email}</p>
                  <p className="text-sm text-muted">
                    {ROLES[invite.role]}, expires {formatDate(invite.expiresAt)}
                  </p>
                  <input readOnly value={inviteLink(invite)} aria-label={`Invite link for ${invite.email}`} className="field mt-2 font-mono text-xs" />
                </div>
                {canManageRole(actor.role, invite.role) && (
                  <ActionForm action={revokeInviteAction.bind(null, slug, invite.id)} submit="Withdraw" buttonClass="btn-danger" />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
