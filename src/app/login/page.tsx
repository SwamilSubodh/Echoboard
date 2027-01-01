import type { Metadata } from "next";
import { AuthForm } from "@/components/auth-form";
import { NarrowPage } from "@/components/narrow-page";
import { safePath } from "@/lib/auth";

export const metadata: Metadata = { title: "Log in" };

type Props = { searchParams: Promise<{ next?: string; email?: string }> };

export default async function LoginPage({ searchParams }: Props) {
  const { next, email } = await searchParams;
  return (
    <NarrowPage title="Log in">
      <AuthForm mode="login" next={safePath(next)} email={email} />
    </NarrowPage>
  );
}
