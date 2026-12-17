import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { buildSystemStatus } from "@/lib/systemStatus";

export const revalidate = 300;

export async function GET() {
  try {
    const sb = createServerClient();
    const status = await buildSystemStatus(sb);
    return NextResponse.json(status);
  } catch (err) {
    console.error("Status API error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
