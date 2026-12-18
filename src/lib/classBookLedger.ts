import { promises as fs } from "fs";
import path from "path";
import type { ClassTrade } from "@/lib/classRotation";

/** Bump when rotation rules change so a stale ledger is not reused. */
export const CLASS_LEDGER_VERSION = 2;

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
  try {
    const raw = await fs.readFile(LEDGER_FILE, "utf8");
    const parsed = JSON.parse(raw) as ClassBookLedger;
    if (parsed.version !== CLASS_LEDGER_VERSION) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function writeClassBookLedger(ledger: ClassBookLedger): Promise<void> {
  await fs.mkdir(LEDGER_DIR, { recursive: true });
  await fs.writeFile(
    LEDGER_FILE,
    JSON.stringify({ ...ledger, version: CLASS_LEDGER_VERSION, savedAt: new Date().toISOString() }),
    "utf8",
  );
}