"use client";

import { signIn } from "next-auth/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { signUp } from "@/app/actions";

type Props = { mode: "login" | "signup"; next: string; email?: string };

export function AuthForm({ mode, next, email }: Props) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const isSignup = mode === "signup";

  async function submit(data: FormData) {
    setPending(true);
    setError(undefined);
    const created = isSignup ? await signUp(data) : {};
    if (created.error) {
      setError(created.error);
      return setPending(false);
    }
    const result = await signIn("credentials", {
      email: data.get("email"),
      password: data.get("password"),
      redirect: false,
    });
    if (!result?.ok) {
      setError("That email and password don’t match.");
      return setPending(false);
    }
    router.push(next);
    router.refresh();
  }

  const other = `?next=${encodeURIComponent(next)}${email ? `&email=${encodeURIComponent(email)}` : ""}`;
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(new FormData(event.currentTarget));
      }}
    >
      {isSignup && (
        <div>
          <label className="label" htmlFor="name">Your name</label>
          <input id="name" name="name" className="field" autoComplete="name" required maxLength={80} />
        </div>
      )}
      <div>
        <label className="label" htmlFor="email">Email</label>
        <input id="email" name="email" type="email" className="field" autoComplete="email" defaultValue={email} required />
      </div>
      <div>
        <label className="label" htmlFor="password">Password</label>
        <input
          id="password"
          name="password"
          type="password"
          className="field"
          autoComplete={isSignup ? "new-password" : "current-password"}
          minLength={isSignup ? 8 : undefined}
          required
        />
        {isSignup && <p className="mt-1 text-sm text-muted">At least 8 characters</p>}
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <button className="btn w-full" disabled={pending}>
        {pending ? "Working…" : isSignup ? "Create account" : "Log in"}
      </button>
      <p className="text-sm text-muted">
        {isSignup ? "Already have an account? " : "New here? "}
        <Link href={(isSignup ? "/login" : "/signup") + other} className="text-brand underline">
          {isSignup ? "Log in" : "Create an account"}
        </Link>
      </p>
    </form>
  );
}
