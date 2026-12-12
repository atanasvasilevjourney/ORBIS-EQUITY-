import { redirect } from "next/navigation";

export default function ScreenerPage({ searchParams }: { searchParams: { symbols?: string } }) {
  const params = new URLSearchParams({ module: "screener-tc2000" });
  if (typeof searchParams.symbols === "string") params.set("symbols", searchParams.symbols);
  redirect(`/chart?${params}`);
}
