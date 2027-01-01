import { compare } from "bcryptjs";
import type { NextAuthOptions } from "next-auth";
import { getServerSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { redirect } from "next/navigation";
import { cache } from "react";
import { systemDb } from "./db";

// Compared against when the email is unknown, so both cases take equally long.
const DUMMY_HASH = "$2b$12$Vdy6QMVNXsszaYMJGRSbv./10vTdjZ6ZT9G7u84pTmu08wFRaSTl2";

export const authOptions: NextAuthOptions = {
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      credentials: { email: {}, password: {} },
      async authorize(credentials) {
        const email = String(credentials?.email ?? "").trim().toLowerCase();
        const password = String(credentials?.password ?? "");
        const user = await systemDb.user.findUnique({ where: { email } });
        const matches = await compare(password, user?.passwordHash ?? DUMMY_HASH);
        return user && matches ? { id: user.id, email: user.email, name: user.name } : null;
      },
    }),
  ],
};

export type SessionUser = { id: string; email: string; name: string };

/**
 * The token says who someone is, never what role they have. Roles are read from
 * the database on each request, so removing someone takes effect at once.
 */
export const getUser = cache(async (): Promise<SessionUser | null> => {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;
  if (!email) return null;
  return systemDb.user.findUnique({
    where: { email },
    select: { id: true, email: true, name: true },
  });
});

export async function requireUser(next = "/app"): Promise<SessionUser> {
  return (await getUser()) ?? redirect(`/login?next=${encodeURIComponent(next)}`);
}

/** Only allows paths on this site, so a link can't send people elsewhere after sign-in. */
export const safePath = (path: unknown): string =>
  typeof path === "string" && /^\/(?![/\\])/.test(path) ? path : "/app";
