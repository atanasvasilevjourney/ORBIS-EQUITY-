import { describe, expect, it } from "vitest";
import { lastExpectedEodDate } from "@/lib/freshness";
import { parseLeaderPayload } from "@/lib/leaderScan";

const asOf = lastExpectedEodDate();
const payload = {
  stale: false,
  summary: {
    asOfDate: asOf,
    namesHeld: 1,
    namesQueued: 1,
    headline: "2026-12-18 · 1 held · 1 for the next open",
  },
  book: [
    {
      symbol: "msft",
      status: "QUEUED",
      companyName: "Microsoft",
      sector: "Technology",
      etf: "XLK",
      ret20Pct: 4.2,
      extPct: 1.1,
      rank: 1,
    },
    {
      symbol: "AAPL",
      status: "HELD",
      companyName: "Apple",
      sector: "Technology",
      etf: "XLK",
      entryDate: "2026-12-11",
      entry: 180,
      last: 186,
      retPct: 3.33,
      ret20Pct: 6.1,
      extPct: 2.4,
      sessionN: 6,
    },
  ],
};

describe("leader scan payload", () => {
  it("keeps held names ahead of the next-open queue and draws the entry", () => {
    const desk = parseLeaderPayload(payload);
    expect(desk.malformed).toBe(false);
    expect(desk.rows.map((row) => row.symbol)).toEqual(["AAPL", "MSFT"]);
    expect(desk.rows[0].levels).toEqual([
      { price: 180, title: "Entry", color: "var(--accent-info)", dashed: true },
    ]);
    expect(desk.rows[0].sessionN).toBe(6);
    expect(desk.rows[1].status).toBe("QUEUED");
    expect(desk.asOf).toBe(asOf);
    expect(desk.stale).toBe(false);
  });

  it("treats a missing book as an unreadable payload", () => {
    expect(parseLeaderPayload({ summary: null }).malformed).toBe(true);
    expect(parseLeaderPayload({ summary: null, book: [], stale: true }).rows).toEqual([]);
  });

  it("drops a row with an unknown status", () => {
    const desk = parseLeaderPayload({
      ...payload,
      book: [{ symbol: "AAPL", status: "BUY" }],
    });
    expect(desk.rows).toEqual([]);
  });
});
