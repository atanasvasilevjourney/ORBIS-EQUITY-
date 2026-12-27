import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { isMissingRelation } from "@/lib/supabase/errors";

type Params = { params: { symbol: string } };

export async function GET(_req: NextRequest, { params }: Params) {
  const symbol = params.symbol?.toUpperCase();
  if (!symbol) {
    return NextResponse.json({ error: "symbol required" }, { status: 400 });
  }
  const sb = createServerClient();
  try {
    const { data: metrics, error } = await sb
      .from("quality_valuation_metrics")
      .select("*")
      .eq("symbol", symbol)
      .maybeSingle();
    if (error) throw error;
    if (!metrics) {
      return NextResponse.json({ error: "not found", symbol }, { status: 404 });
    }
    const { data: history } = await sb
      .from("financial_annual_history")
      .select("*")
      .eq("symbol", symbol)
      .order("fiscal_year_end", { ascending: false });
    return NextResponse.json({ symbol, metrics, annualHistory: history ?? [] });
  } catch (err) {
    if (isMissingRelation(err)) {
      return NextResponse.json({ error: "schema pending", symbol }, { status: 503 });
    }
    console.error("compounders detail", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}