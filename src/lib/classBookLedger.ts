import { promises as fs } from "fs";
import path from "path";
import type { ClassTrade } from "@/lib/classRotation";
import { createServerClient } from "@/lib/supabase/server";

/** Bump when rotation rules change so a stale ledger is not reused. */
export const CLASS_LEDGER_VERSION = 2;

export const CLASS_LEDGER_PROFILE = "conservative" as const;

export type ClassLedgerLot = { shares: number; entry: number; day: string };

export type ClassBookLedger = {
  version: number;
  savedAt: string;
  start: string | null;
  lastDay: string | null;
  equity: number;
  shares: Record<string, number>;
  lots: Record<string, ClassLedgerLot[]>;
  journal: ClassTrade[];
  monthly: { date: string; equity: number }[];
  rets: number[];
  exposures: number[];
  rebalances: number;
  totalCostsUsd: number;
};

const LEDGER_DIR = path.join(process.cwd(), "data");
const LEDGER_FILE = path.join(LEDGER_DIR, "class-book-ledger.json");

function parseLedger(raw: unknown): ClassBookLedger | null {
  if (!raw || typeof raw !== "object") return null;
  const parsed = raw as ClassBookLedger;
  if (parsed.version !== CLASS_LEDGER_VERSION) return null;
  return parsed;
}

function supabaseConfigured(): boolean {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_KEY ??
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return Boolean(url && key);
}

function isMissingTableError(message: string): boolean {
  return message.includes("PGRST205") || message.toLowerCase().includes("does not exist");
}

async function readClassBookLedgerFromFile(): Promise<ClassBookLedger | null> {
  try {
    const raw = await fs.readFile(LEDGER_FILE, "utf8");
    return parseLedger(JSON.parse(raw));
  } catch {
    return null;
  }
}

async function readClassBookLedgerFromSupabase(): Promise<ClassBookLedger | null> {
  if (!supabaseConfigured()) return null;
  try {
    const sb = createServerClient();
    const { data, error } = await sb
      .from("paper_class_ledger")
      .select("payload, version")
      .eq("profile", CLASS_LEDGER_PROFILE)
      .maybeSingle();
    if (error) {
      if (isMissingTableError(error.message)) return null;
      console.warn("class ledger read (supabase):", error.message);
      return null;
    }
    if (!data?.payload) return null;
    const fromRow = parseLedger(data.payload);
    if (fromRow && data.version !== CLASS_LEDGER_VERSION) return null;
    return fromRow;
  } catch (err) {
    console.warn("class ledger read (supabase):", err);
    return null;
  }
}

export function emptyLedger(): ClassBookLedger {
  return {
    version: CLASS_LEDGER_VERSION,
    savedAt: new Date().toISOString(),
    start: null,
    lastDay: null,
    equity: 100_000,
    shares: {},
    lots: {},
    journal: [],
    monthly: [],
    rets: [],
    exposures: [],
    rebalances: 0,
    totalCostsUsd: 0,
  };
}

export async function readClassBookLedger(): Promise<ClassBookLedger | null> {
  const remote = await readClassBookLedgerFromSupabase();
  if (remote) return remote;
  return readClassBookLedgerFromFile();
}

async function writeClassBookLedgerToFile(ledger: ClassBookLedger): Promise<void> {
  await fs.mkdir(LEDGER_DIR, { recursive: true });
  await fs.writeFile(
    LEDGER_FILE,
    JSON.stringify({ ...ledger, version: CLASS_LEDGER_VERSION, savedAt: new Date().toISOString() }),
    "utf8",
  );
}

async function writeClassBookLedgerToSupabase(ledger: ClassBookLedger): Promise<boolean> {
  if (!supabaseConfigured()) return false;
  try {
    const payload = { ...ledger, version: CLASS_LEDGER_VERSION, savedAt: new Date().toISOString() };
    const sb = createServerClient();
    const { error } = await sb.from("paper_class_ledger").upsert(
      {
        profile: CLASS_LEDGER_PROFILE,
        version: CLASS_LEDGER_VERSION,
        payload,
        saved_at: payload.savedAt,
      },
      { onConflict: "profile" },
    );
    if (error) {
      if (isMissingTableError(error.message)) return false;
      console.warn("class ledger write (supabase):", error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn("class ledger write (supabase):", err);
    return false;
  }
}

export async function writeClassBookLedger(ledger: ClassBookLedger): Promise<void> {
  const saved = await writeClassBookLedgerToSupabase(ledger);
  if (!saved) {
    await writeClassBookLedgerToFile(ledger);
  }
}