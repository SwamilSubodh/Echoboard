import Link from "next/link";

export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2 font-semibold tracking-tight">
      <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
        <circle cx="6" cy="11" r="3" className="fill-brand" />
        <path
          d="M11.5 5.5a8 8 0 0 1 0 11M15.5 2.5a12.5 12.5 0 0 1 0 17"
          className="stroke-brand"
          strokeWidth="2"
          strokeLinecap="round"
          fill="none"
        />
      </svg>
      Echoboard
    </Link>
  );
}
