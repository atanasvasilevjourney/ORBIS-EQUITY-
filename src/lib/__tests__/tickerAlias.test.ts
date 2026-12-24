import { describe, expect, it } from "vitest";
import { resolveTickerAlias } from "@/lib/tickerAlias";

describe("resolveTickerAlias", () => {
  it("maps FI to FISV", () => {
    expect(resolveTickerAlias("FI")).toBe("FISV");
    expect(resolveTickerAlias("fi")).toBe("FISV");
  });
  it("passes through unknown tickers", () => {
    expect(resolveTickerAlias("AAPL")).toBe("AAPL");
  });
});