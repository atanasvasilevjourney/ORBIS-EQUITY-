"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ModuleHeader } from "@/components/ui/ModuleHeader";

export default function CompounderDetailPage() {
  const params = useParams();
  const symbol = String(params.symbol ?? "").toUpperCase();
  const [data, setData] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    if (!symbol) return;
    fetch(`/api/compounders/${symbol}`)
      .then((r) => r.json())
      .then(setData)
      .catch(console.error);
  }, [symbol]);

  const metrics = (data?.metrics ?? {}) as Record<string, unknown>;

  return (
    <div className="mx-auto max-w-[1200px] px-3 sm:px-5 py-6 space-y-4">
      <ModuleHeader
        module="COMPOUNDERS"
        title={symbol}
        description={String(metrics.company_name ?? "Quality & valuation detail")}
      />
      <Link href="/compounders" className="text-xs text-[var(--accent-info)]">
        ← Back to compounders
      </Link>
      <pre className="text-[11px] overflow-auto glass-panel p-4 rounded-xl border border-[var(--border)] max-h-[70vh]">
        {JSON.stringify(metrics, null, 2)}
      </pre>
    </div>
  );
}