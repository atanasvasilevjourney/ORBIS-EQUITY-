import { describe, expect, it, vi, beforeEach } from "vitest";
import { CLASS_LEDGER_VERSION, emptyLedger, readClassBookLedger, writeClassBookLedger } from "@/lib/classBookLedger";

const upsert = vi.fn().mockResolvedValue({ error: null });
const maybeSingle = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle,
        }),
      }),
      upsert,
    }),
  }),
}));

describe("class book ledger", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_KEY;
  });

  it("returns empty-shaped defaults", () => {
    const ledger = emptyLedger();
    expect(ledger.version).toBe(CLASS_LEDGER_VERSION);
    expect(ledger.equity).toBe(100_000);
  });

  it("reads conservative state from supabase when configured", async () => {
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_KEY = "service-key";
    const seed = { ...emptyLedger(), start: "2016-12-19", equity: 120_000 };
    maybeSingle.mockResolvedValue({ data: { payload: seed, version: CLASS_LEDGER_VERSION }, error: null });

    const ledger = await readClassBookLedger();
    expect(ledger?.start).toBe("2016-12-19");
    expect(ledger?.equity).toBe(120_000);
  });

  it("upserts to supabase on write when configured", async () => {
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_KEY = "service-key";
    const seed = emptyLedger();
    await writeClassBookLedger(seed);
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({ profile: "conservative", version: CLASS_LEDGER_VERSION }),
      { onConflict: "profile" },
    );
  });
});