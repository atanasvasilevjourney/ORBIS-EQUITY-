import { expect, test, type Page } from "@playwright/test";
import { computeVolatilityStudy } from "../src/lib/chartVolatility";
import { lastExpectedEodDate } from "../src/lib/freshness";

const date = lastExpectedEodDate();
const names = ["MSFT", "AAPL"].map((ticker) => ({
  priceAsOf: date, priceVerified: true,
  ticker, companyName: ticker === "MSFT" ? "Microsoft" : "Apple", last: 101, vote: "BUY",
  bias: "LONG", confidence: "HIGH", levels: [{ price: 100, label: "Pivot", kind: "pivot" }],
  scenarios: [], ideas: [], rsi: 58, compositeScore: ticker === "MSFT" ? 80 : 70,
}));
const summary = { asOfDate: date, sessionDate: date, names: 2 };

async function desks(page: Page) {
  for (const endpoint of ["bias", "analysis"]) {
    await page.route(`**/api/${endpoint}`, route => route.fulfill({ json: { names, summary, stale: false } }));
  }
  await page.route("**/api/orb", route => route.fulfill({ json: {
    summary, watch: [{ ...names[1], status: "BREAKOUT", orLow: 98, orHigh: 100, entry: 101, stop: 99, takeProfit: 103, gapPct: 5 }],
    orders: [], stale: false,
  } }));
  await page.route("**/api/loop", route => route.fulfill({ json: {
    summary, stale: false, book: [{ ...names[0], priceAsOfDate: date, side: "LONG", shares: 5, entry: 99, stop: 95, unrealizedPnlUsd: 10 }],
    orders: [{ id: "a", ticker: "MSFT", action: "BUY", type: "LIMIT", shares: 3, limitPrice: 97 }],
    strategy: { donchianVwap: { asOf: date, knownOn: date, entryCandidates: [{ symbol: "AAPL", score: 85, reason: "Breakout" }], exitHints: [] } },
  } }));
  await page.route("**/api/chart/**", route => route.fulfill({ json: {
    ticker: new URL(route.request().url()).pathname.split("/").pop(), interval: "1d", source: "prices_daily",
    basis: new URL(route.request().url()).searchParams.get("basis") ?? "adjusted",
    candles: ["2024-02-20", date].map(time => ({ time, open: 99, high: 102, low: 98, close: 101 })),
  } }));
}

test("module switches preserve selection, request the correct timeframe and flag daily fallback", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await desks(page);
  await page.goto("/chart?module=analysis");
  await expect(page.getByText(/selected MSFT/)).toBeVisible();
  await expect(page.getByText(/Raw daily/)).toBeVisible();
  await page.getByRole("button", { name: /Select AAPL/ }).click();
  await expect(page.getByText("selected AAPL", { exact: false })).toBeVisible();
  const go = async (id: string) => {
    await page.locator(`aside a[href="/chart?module=${id}"]`).click();
    await expect(page).toHaveURL(`/chart?module=${id}`);
    await expect(page.locator(".tv-lightweight-charts")).toBeVisible();
  };
  await go("bias");
  const request = page.waitForRequest("**/api/chart/AAPL?interval=5m");
  await go("orb");
  await request;
  await expect(page.getByText(/showing daily/i)).toBeVisible();
  await go("loop-positions");
  await go("loop-orders");
  await go("loop-signals");
  await go("analysis");
  await expect(page.getByText(/selected AAPL/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("linked symbols narrow research modules to the basket", async ({ page }) => {
  await desks(page);
  await page.goto("/chart?module=analysis&symbols=AAPL");
  await expect(page.getByText(/linked AAPL/)).toBeVisible();
  await expect(page.getByText(/selected AAPL/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Select MSFT/ })).toHaveCount(0);
});

test("analysis chart shows ATR% volatility pane with SMA and MACD", async ({ page }) => {
  const volCandles = Array.from({ length: 50 }, (_, i) => {
    const d = new Date("2024-01-02T12:00:00Z");
    d.setUTCDate(d.getUTCDate() + i);
    const time = d.toISOString().slice(0, 10);
    const close = 100 + i * 0.15;
    return { time, open: close - 0.5, high: close + 1.2, low: close - 1.1, close };
  });
  const volatility = computeVolatilityStudy(volCandles)!;
  await desks(page);
  await page.route("**/api/chart/**", (route) =>
    route.fulfill({
      json: {
        ticker: "MSFT",
        interval: "1d",
        source: "prices_daily",
        basis: "raw",
        candles: volCandles,
        volatility,
      },
    })
  );
  await page.goto("/chart?module=analysis");
  await expect(page.getByRole("heading", { name: "Stock analysis", level: 1 })).toBeVisible();
  await expect(page.getByText(/selected MSFT/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Volatility study" })).toBeVisible();
  await expect(page.getByText(/ATR\(14\)/)).toBeVisible();
  await expect(page.getByRole("button", { name: "VOL", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "RSI", exact: true }).click();
  await expect(page.getByRole("button", { name: "RSI", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "PIVOT", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "S/R", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "MARK", exact: true }).click();
  await expect(page.getByRole("button", { name: "MARK", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".tv-lightweight-charts")).toHaveCount(1);
});

test("CHARTS layout fills the browser viewport at desktop resolution", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await desks(page);
  await page.goto("/chart?module=analysis");
  await expect(page.getByText(/selected MSFT/)).toBeVisible();
  const layoutBar = page.locator("div").filter({ hasText: "LAYOUT" }).first();
  const splitChart = page.locator(".tv-lightweight-charts").first();
  await expect(splitChart).toBeVisible({ timeout: 15_000 });
  const splitBox = await splitChart.boundingBox();
  expect(splitBox).not.toBeNull();
  expect(splitBox!.height).toBeGreaterThan(360);
  expect(900 - (splitBox!.y + splitBox!.height)).toBeLessThan(280);

  await layoutBar.getByRole("button", { name: "CHART", exact: true }).click();
  await expect(page.getByText("Esc · SPLIT to restore")).toBeVisible();
  const chart = page.locator(".tv-lightweight-charts").first();
  await expect(chart).toBeVisible({ timeout: 15_000 });
  const box = await chart.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y).toBeLessThan(220);
  expect(box!.height).toBeGreaterThan(600);
  expect(box!.width).toBeGreaterThan(1200);
  if (process.env.WALKTHROUGH_SHOT) {
    await page.screenshot({ path: process.env.WALKTHROUGH_SHOT, fullPage: false });
  }
  await page.keyboard.press("Escape");
  await expect(page.getByText("Esc · SPLIT to restore")).toHaveCount(0);
});

test("daily chart overlays floor pivots and unique swing S/R", async ({ page }) => {
  const candles = Array.from({ length: 40 }, (_, i) => {
    const d = new Date("2024-01-02T12:00:00Z");
    d.setUTCDate(d.getUTCDate() + i);
    return {
      time: d.toISOString().slice(0, 10),
      open: 100,
      high: i === 20 ? 130 : 105,
      low: i === 12 ? 80 : 95,
      close: 100,
      volume: 1_000_000,
    };
  });
  await desks(page);
  await page.route("**/api/chart/**", (route) =>
    route.fulfill({
      json: {
        ticker: "MSFT",
        interval: "1d",
        source: "prices_daily",
        basis: "raw",
        candles,
      },
    })
  );
  await page.goto("/chart?module=analysis");
  await expect(page.getByRole("button", { name: "PIVOT", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "S/R", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".tv-lightweight-charts")).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/chart-pivots-sr.png", fullPage: true });
  await page.getByRole("button", { name: "PIVOT", exact: true }).click();
  await expect(page.getByRole("button", { name: "PIVOT", exact: true })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "PIVOT", exact: true }).click();
  await expect(page.getByRole("button", { name: "PIVOT", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("price-action view hides indicators and keeps the mark tool", async ({ page }) => {
  const candles = Array.from({ length: 40 }, (_, i) => {
    const d = new Date("2024-01-02T12:00:00Z");
    d.setUTCDate(d.getUTCDate() + i);
    return {
      time: d.toISOString().slice(0, 10),
      open: 100,
      high: 105,
      low: 95,
      close: 100,
      volume: 1_000_000,
    };
  });
  await desks(page);
  await page.route("**/api/chart/**", (route) =>
    route.fulfill({
      json: { ticker: "MSFT", interval: "1d", source: "prices_daily", basis: "raw", candles },
    })
  );
  await page.goto("/chart?module=analysis");
  await expect(page.getByRole("button", { name: "PA", exact: true })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "PA", exact: true }).click();
  await expect(page.getByRole("button", { name: "PA", exact: true })).toHaveAttribute("aria-pressed", "true");
  for (const name of ["VOL", "SMA", "EMA", "PIVOT", "S/R"]) {
    await expect(page.getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "false");
  }
  await page.getByRole("button", { name: "MARK", exact: true }).click();
  await expect(page.getByRole("button", { name: "MARK", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: "/opt/cursor/artifacts/chart-price-action.png", fullPage: true });
  await page.getByRole("button", { name: "PA", exact: true }).click();
  await expect(page.getByRole("button", { name: "PA", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("button", { name: "VOL", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "PIVOT", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("triangle desk lists volume confirmation, measured target, and symmetrical filter", async ({ page }) => {
  await desks(page);
  await page.route("**/api/triangle**", (route) =>
    route.fulfill({
      json: {
        asOfDate: "2024-02-20",
        headline: "1 triangle setups · volume-confirmed",
        names: 1,
        dataSource: "live_yahoo",
        disclaimer:
          "Breakouts need a close through the trendline and volume ≥ 1.5× the prior 20-bar average. Close-through without volume is a probe.",
        rows: [
          {
            symbol: "MSFT",
            barDate: "2024-02-20",
            patternType: "symmetrical",
            status: "breakout_up",
            score: 72,
            close: 420,
            supportPrice: 400,
            resistancePrice: 410,
            geometry: {
              support: { from: "2024-01-02", to: "2024-02-20", price: 400, price_start: 390, price_end: 400 },
              resistance: { from: { time: "2024-01-02", price: 430 }, to: { time: "2024-02-20", price: 410 } },
            },
            companyName: "Microsoft",
            target: 420,
            stop: 395,
            rr: 1.8,
            volumeRatio: 1.8,
            volumeConfirmed: true,
          },
        ],
      },
    })
  );
  await page.goto("/triangle");
  await expect(page.getByRole("heading", { name: "TRIANGLE BREAKOUT" })).toBeVisible();
  await expect(page.getByText(/A breakout is a close through the trendline with volume/)).toBeVisible();
  await expect(page.getByRole("button", { name: "SYMMETRICAL" })).toBeVisible();
  await expect(page.getByText("VOL OK", { exact: false })).toBeVisible();
  await expect(page.getByText(/tgt 420/)).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "VOL" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "TGT" })).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/triangle-volume-target.png", fullPage: true });
});

test("mobile list opens the selected chart and hands off to watchlist and Portfolio Studio", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await desks(page);
  await page.goto("/chart?module=bias");
  await page.getByRole("navigation", { name: "Chart modules" }).getByRole("link", { name: "Analysis" }).click();
  await expect(page).toHaveURL(/module=analysis/);
  await expect(page.getByRole("heading", { name: "Stock analysis", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: /Select AAPL/ }).click();
  await expect(page.locator(".tv-lightweight-charts")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Add to watchlist" }).click();
  await expect(page.getByRole("button", { name: "On watchlist" })).toBeVisible();
  await page.getByRole("link", { name: "Portfolio Studio" }).click();
  await expect(page.locator("#pf-search")).toHaveValue("AAPL");
  await expect(page.getByRole("button", { name: /AAPL.*Already held/ })).toBeDisabled();
});

test("a bad response clears the chart and offers a retry", async ({ page }) => {
  await desks(page);
  await page.route("**/api/chart/AAPL*", route => route.fulfill({ json: { ticker: "MSFT", candles: [] } }));
  await page.goto("/chart?module=analysis");
  await expect(page.locator(".tv-lightweight-charts")).toBeVisible();
  await page.getByRole("button", { name: /Select AAPL/ }).click();
  await expect(page.getByRole("button", { name: "Retry chart" })).toBeVisible();
  await expect(page.locator(".tv-lightweight-charts")).toHaveCount(0);
});

test("the full Loop terminal distinguishes exposure from risk", async ({ page }) => {
  await desks(page);
  await page.goto("/loop");
  await expect(page.getByText("DEPLOYED", { exact: true })).toBeVisible();
  await expect(page.getByText("OPEN RISK", { exact: true })).toHaveCount(0);
  await expect(page.getByText("NOTIONAL $", { exact: true })).toBeVisible();
});

test("linked symbols survive redirects without changing the saved watchlist; portfolio requires confirmation", async ({ page }) => {
  await desks(page);
  await page.route("**/api/summary*", route => route.fulfill({ json: { asOfDate: date } }));
  await page.route("**/api/screener*", route => {
    const symbols = new URL(route.request().url()).searchParams.get("symbols")?.split(",") ?? [];
    return route.fulfill({ json: symbols.map(symbol => ({ symbol, price: 101, dayPct: 2 })) });
  });
  await page.goto("/trade?symbols=AMP,AVGO");
  await expect(page.getByText("AMP outside Portfolio Studio")).toBeVisible();
  await expect(page.getByRole("link", { name: "Portfolio Studio" })).toHaveCount(0);
  for (const label of ["Watchlist", "Trade"]) {
    await page.locator("aside").getByRole("link", { name: label, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: label })).toBeVisible();
    await expect(page.getByText(/Linked symbols · AMP,AVGO/)).toBeVisible();
  }
  await page.getByRole("button", { name: "Select AVGO" }).click();
  expect(await page.evaluate(() => localStorage.getItem("orbis-focus-universe"))).toBeNull();
  await page.getByRole("link", { name: "Portfolio Studio" }).click();
  await expect(page.getByRole("slider", { name: "AVGO slider" })).toHaveCount(0);
  await page.getByRole("button", { name: /AVGO.*Add at 5%/ }).click();
  await expect(page.getByRole("slider", { name: "AVGO slider" })).toHaveValue("5");
});
