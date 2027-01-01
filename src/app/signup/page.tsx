import type { Metadata } from "next";
import { AuthForm } from "@/components/auth-form";
import { NarrowPage } from "@/components/narrow-page";
import { safePath } from "@/lib/auth";

export const metadata: Metadata = { title: "Create your account" };

type Props = { searchParams: Promise<{ next?: string; email?: string }> };

export default async function SignupPage({ searchParams }: Props) {
  const { next, email } = await searchParams;
  return (
    <NarrowPage title="Create your account">
      <AuthForm mode="signup" next={safePath(next)} email={email} />
    </NarrowPage>
  );
}
