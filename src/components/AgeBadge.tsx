"use client";

import { useEffect, useState } from "react";

interface AgeBadgeProps {
  batchTime?: string | Date | null;
  ageFrozenAt?: string | Date | null;
  effectiveAmberMin?: number | null;
  effectiveRedMin?: number | null;
  effectiveShelfLifeMin?: number | null;
  size?: "sm" | "md" | "lg";
}

export function AgeBadge({
  batchTime,
  ageFrozenAt,
  effectiveAmberMin = 90,
  effectiveRedMin = 105,
  effectiveShelfLifeMin = 120,
  size = "sm",
}: AgeBadgeProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!batchTime || ageFrozenAt) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [batchTime, ageFrozenAt]);

  if (!batchTime) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-600">
        Not batched
      </span>
    );
  }

  const batchMs = new Date(batchTime).getTime();
  const refMs = ageFrozenAt ? new Date(ageFrozenAt).getTime() : nowMs;
  const elapsedSec = Math.max(0, Math.floor((refMs - batchMs) / 1000));
  const ageMin = Math.floor(elapsedSec / 60);
  const shelfLife = effectiveShelfLifeMin ?? 120;
  const amber = effectiveAmberMin ?? 90;
  const red = effectiveRedMin ?? 105;
  const remainingMin = shelfLife - ageMin;

  let colorClass = "bg-emerald-600 text-white";
  let label = "GREEN";
  if (ageMin >= shelfLife) {
    colorClass = "bg-red-950 text-red-100 ring-2 ring-red-500 animate-pulse";
    label = "EXPIRED";
  } else if (ageMin >= red) {
    colorClass = "bg-red-600 text-white";
    label = "RED";
  } else if (ageMin >= amber) {
    colorClass = "bg-amber-500 text-slate-950";
    label = "AMBER";
  }

  if (size === "lg") {
    return (
      <div className={`rounded-xl p-4 text-center shadow-sm ${colorClass}`}>
        <div className="text-xs uppercase tracking-wider font-semibold opacity-90">
          Concrete Age ({label})
        </div>
        <div className="text-4xl font-black mt-1 tabular-nums">
          {ageMin} min
        </div>
        <div className="text-sm font-medium mt-1">
          {remainingMin >= 0
            ? `${remainingMin} min remaining (of ${shelfLife}m)`
            : `EXPIRED by ${Math.abs(remainingMin)} min`}
        </div>
      </div>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-semibold tabular-nums ${
        size === "md" ? "px-3 py-1 text-sm" : "px-2.5 py-0.5 text-xs"
      } ${colorClass}`}
      title={`Elapsed: ${ageMin}m | Limit: ${shelfLife}m (Amber ${amber}m / Red ${red}m)`}
    >
      <span>{ageMin}m</span>
      <span className="opacity-80">
        {remainingMin >= 0 ? `(${remainingMin}m left)` : `(EXP +${Math.abs(remainingMin)}m)`}
      </span>
    </span>
  );
}
