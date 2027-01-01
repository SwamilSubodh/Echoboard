import { softLimitOf } from "@/config/plans";

export function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const full = used >= limit;
  const near = used >= softLimitOf(limit);
  return (
    <div>
      <div className="flex justify-between gap-4 text-sm">
        <span>{label}</span>
        <span className="tabular-nums">
          {used.toLocaleString("en-IN")} of {limit.toLocaleString("en-IN")}
        </span>
      </div>
      <div
        className="mt-2 h-2 overflow-hidden rounded-full bg-line"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(used, limit)}
      >
        <div
          className={`h-full ${full ? "bg-danger" : near ? "bg-amber-500" : "bg-brand"}`}
          style={{ width: `${Math.min(100, (used / limit) * 100)}%` }}
        />
      </div>
    </div>
  );
}
