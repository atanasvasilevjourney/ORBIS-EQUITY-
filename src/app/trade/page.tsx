import { redirect } from "next/navigation";

export default function TradePage({ searchParams }: { searchParams: { symbols?: string } }) {
  const params = new URLSearchParams({ module: "screener-tos" });
  if (typeof searchParams.symbols === "string") params.set("symbols", searchParams.symbols);
  redirect(`/chart?${params}`);
}
