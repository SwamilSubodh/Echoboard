import Link from "next/link";
import { NarrowPage } from "@/components/narrow-page";

export default function NotFound() {
  return (
    <NarrowPage title="We can’t find that page">
      <p className="mb-6 text-muted">It may not exist, or your account may not have access to it.</p>
      <Link href="/app" className="btn">Go to your organisations</Link>
    </NarrowPage>
  );
}
