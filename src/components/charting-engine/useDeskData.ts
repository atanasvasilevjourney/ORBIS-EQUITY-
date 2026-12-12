"use client";

import { useEffect, useState } from "react";
import { fetchJson } from "@/lib/clientFetch";

/** Key the result as well as the request: even the first render after a switch
 * must never pair the previous ticker's candles with the new ticker's levels. */
export function useDeskData<T>(url: string | null) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ url: string; attempt: number; data: T | null; status: number }>();
  useEffect(() => {
    setResult(undefined);
    if (!url) return;
    const controller = new AbortController();
    fetchJson<T>(url, undefined, { signal: controller.signal, timeoutMs: 60_000 }).then(res => {
      if (!controller.signal.aborted) {
        setResult({ url, attempt, data: res.ok ? res.data : null, status: res.status });
      }
    });
    return () => controller.abort();
  }, [url, attempt]);

  const current = result?.url === url && result?.attempt === attempt ? result : null;
  return {
    data: current?.data ?? null,
    loading: !!url && !current,
    error: !!current && current.data == null,
    status: current?.status,
    retry: () => setAttempt(n => n + 1),
  };
}
