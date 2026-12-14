"use client";

import { useSearchParams } from "next/navigation";
import { parseSymbolsQueryParam } from "@/lib/symbolsQuery";

export function useLinkedSymbolsParam(): string[] {
  return parseSymbolsQueryParam(useSearchParams().get("symbols"));
}

export function filterNamesByLinked<T extends { ticker: string }>(names: T[], linked: string[]): T[] {
  if (!linked.length) return names;
  const allow = new Set(linked);
  const order = new Map(linked.map((s, i) => [s, i]));
  return names
    .filter((n) => allow.has(n.ticker))
    .sort((a, b) => (order.get(a.ticker) ?? 999) - (order.get(b.ticker) ?? 999));
}

export function filterRowsByLinked<T extends { id: string }>(rows: T[], linked: string[]): T[] {
  if (!linked.length) return rows;
  const allow = new Set(linked);
  const order = new Map(linked.map((s, i) => [s, i]));
  return rows
    .filter((r) => allow.has(r.id))
    .sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999));
}