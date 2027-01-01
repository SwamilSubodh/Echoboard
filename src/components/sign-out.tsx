"use client";

import { signOut } from "next-auth/react";

export function SignOut() {
  return (
    <button
      className="text-sm text-muted hover:underline"
      onClick={() => signOut({ callbackUrl: "/" })}
    >
      Log out
    </button>
  );
}
