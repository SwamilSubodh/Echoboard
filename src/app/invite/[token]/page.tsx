import type { Metadata } from "next";
import Link from "next/link";
import { acceptInviteAction } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { NarrowPage } from "@/components/narrow-page";
import { SignOut } from "@/components/sign-out";
import { getUser } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { previewInvite } from "@/server/members";

// The address holds a secret, so don't pass it on to other sites.
export const metadata: Metadata = { title: "Invite", referrer: "no-referrer" };

async function load(token: string) {
  try {
    return await previewInvite(token);
  } catch (error) {
    if (error instanceof AppError) return { problem: error.message };
    throw error;
  }
}

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await load(token);
  if ("problem" in invite) {
    return (
      <NarrowPage title="This invite can’t be used">
        <p>{invite.problem}</p>
      </NarrowPage>
    );
  }
  const user = await getUser();
  const query = `?next=${encodeURIComponent(`/invite/${token}`)}&email=${encodeURIComponent(invite.email)}`;
  return (
    <NarrowPage title={`Join ${invite.organisation}`}>
      <p className="mb-6 text-muted">
        You’re invited as {invite.role === "ADMIN" ? "an admin" : "a member"}, using {invite.email}.
      </p>
      {!user && (
        <div className="flex gap-2">
          <Link href={`/signup${query}`} className="btn">Create account</Link>
          <Link href={`/login${query}`} className="btn-quiet">Log in</Link>
        </div>
      )}
      {user && user.email === invite.email && (
        <ActionForm action={acceptInviteAction.bind(null, token)} submit="Accept invite" />
      )}
      {user && user.email !== invite.email && (
        <>
          <p className="mb-3">You’re logged in as {user.email}. Log out, then open this link again.</p>
          <SignOut />
        </>
      )}
    </NarrowPage>
  );
}
