import { describe, expect, it } from "vitest";
import { gateOrders } from "@/lib/signalGate";

describe("signalGate", () => {
  it("drops orders entirely when signals are suppressed", () => {
    const orders = [{ action: "BUY", type: "ENTER", reason: "breakout" }];
    expect(gateOrders(orders, true)).toEqual([]);
    expect(gateOrders(orders, false)).toEqual(orders);
  });
});