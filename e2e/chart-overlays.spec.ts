import { expect, test, type Page } from "@playwright/test";
import { lastExpectedEodDate } from "../src/lib/freshness";

const SESSION_DATE = lastExpectedEodDate();
const SYMBOLS = ["AAPL", "MSFT"] as const;

const levelPrice = {
  bias: { AAPL: 108.37, MSFT: 208.73 },
  position: { AAPL: 107.31, MSFT: 207.61 },
  order: { AAPL: 106.29, MSFT: 206.59 },
} as const;

const dailyCandles = (symbol: (typeof SYMBOLS)[number]) =>
  Array.from({ length: 40 }, (_, index) => {
    const base = (symbol === "AAPL" ? 100 : 200) + index * 0.25;
    const time = new Date(`${SESSION_DATE}T00:00:00.000Z`);
    time.setUTCDate(time.getUTCDate() - (39 - index));
    return {
      time: time.toISOString().slice(0, 10),
      open: base,
      high: base + 2,
      low: base - 1,
      close: index === 39 ? (symbol === "AAPL" ? 111 : 211) : base + 0.5,
      volume: 1_000_000 + index,
    };
  });

const intradayCandles = (symbol: (typeof SYMBOLS)[number]) => {
  const sessionStart = Date.parse(`${SESSION_DATE}T14:30:00.000Z`) / 1000;
  return Array.from({ length: 40 }, (_, index) => {
    const base = (symbol === "AAPL" ? 100 : 200) + index * 0.25;
    return {
      time: sessionStart + index * 300,
      open: base,
      high: base + 2,
      low: base - 1,
      close: index === 39 ? (symbol === "AAPL" ? 111 : 211) : base + 0.5,
      volume: 1_000_000 + index,
    };
  });
};

async function mockChartDesk(page: Page) {
  await page.addInitScript(() => {
    const original = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (...args) {
      const canvas = this.canvas as HTMLCanvasElement & { __fillTextLabels?: string[] };
      (canvas.__fillTextLabels ??= []).push(String(args[0]));
      return original.apply(this, args);
    };
  });

  await page.route("**/api/chart/**", async (route) => {
    const url = new URL(route.request().url());
    const match = url.pathname.match(/\/api\/chart\/([^/]+)$/);
    const symbol = decodeURIComponent(match?.[1] ?? "AAPL") as (typeof SYMBOLS)[number];
    const intraday = url.searchParams.get("interval") === "5m";
    const data = intraday ? intradayCandles(symbol) : dailyCandles(symbol);
    await route.fulfill({
      json: {
        ticker: symbol,
        interval: intraday ? "5m" : "1d",
        source: "overlay-regression",
        candles: data,
        swing: {
          ema49: data.map((_, index) => 98 + index * 0.2),
          ema50: data.map((_, index) => 99 + index * 0.2),
          ema200: data.map((_, index) => 95 + index * 0.1),
          ema200High: data.map((_, index) => 96 + index * 0.1),
        },
        vwapSession: data.map((_, index) => 100 + index * 0.15),
        vwapAnchored: data.map((_, index) => 101 + index * 0.15),
      },
    });
  });

  await page.route("**/api/bias", (route) =>
    route.fulfill({
      json: {
        summary: { asOfDate: SESSION_DATE },
        stale: false,
        signalsSuppressed: false,
        names: SYMBOLS.map((ticker) => ({
          ticker,
          companyName: ticker,
          last: ticker === "AAPL" ? 111 : 211,
          priceAsOf: SESSION_DATE,
          priceVerified: true,
          bias: "LONG",
          levels: [
            {
              price: levelPrice.bias[ticker],
              label: `${ticker} pivot`,
              kind: "pivot",
            },
          ],
          ideas: [],
        })),
      },
    })
  );
  await page.route("**/api/loop", (route) =>
    route.fulfill({
      json: {
        summary: {
          asOfDate: SESSION_DATE,
          equity: 100_000,
          deployedPct: 0.2,
          openRiskPct: 0.01,
          names: 2,
        },
        stale: false,
        book: SYMBOLS.map((ticker) => ({
          ticker,
          companyName: ticker,
          shares: 10,
          entry: levelPrice.position[ticker],
          stop: levelPrice.position[ticker] - 5.17,
          last: ticker === "AAPL" ? 111 : 211,
          priceAsOfDate: SESSION_DATE,
        })),
        orders: SYMBOLS.map((ticker) => ({
          id: `order-${ticker}`,
          ticker,
          action: "BUY",
          type: "LIMIT",
          shares: 5,
          limitPrice: levelPrice.order[ticker],
        })),
        strategy: {
          donchianVwap: {
            asOf: SESSION_DATE,
            knownOn: SESSION_DATE,
            entryCandidates: [],
            exitHints: [],
          },
        },
      },
    })
  );
}

async function renderedLabels(page: Page) {
  await page.evaluate(() => {
    document.querySelectorAll<HTMLCanvasElement>(".tv-lightweight-charts canvas").forEach((canvas) => {
      (canvas as HTMLCanvasElement & { __fillTextLabels?: string[] }).__fillTextLabels = [];
    });
  });
  const viewport = page.viewportSize() ?? { width: 1280, height: 720 };
  await page.setViewportSize({ width: viewport.width - 1, height: viewport.height });
  await page.setViewportSize(viewport);
  await page.waitForTimeout(150);
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLCanvasElement>(".tv-lightweight-charts canvas")).flatMap(
      (canvas) =>
        (canvas as HTMLCanvasElement & { __fillTextLabels?: string[] }).__fillTextLabels ?? []
    )
  );
}

test("daily bias levels survive ticker switches, rapid switches, and chart remounts", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockChartDesk(page);
  await page.goto("/chart?module=bias");

  await expect(page.locator(".tv-lightweight-charts")).toBeVisible();
  await expect.poll(() => renderedLabels(page)).toContain(levelPrice.bias.AAPL.toFixed(2));

  await page.getByRole("button", { name: /Select MSFT/ }).click();
  await expect(page.getByText("selected MSFT", { exact: false })).toBeVisible();
  await expect.poll(() => renderedLabels(page)).toContain(levelPrice.bias.MSFT.toFixed(2));

  await page.getByRole("button", { name: /Select AAPL/ }).click();
  await page.getByRole("button", { name: /Select MSFT/ }).click();
  await page.getByRole("button", { name: /Select AAPL/ }).click();
  await expect(page.getByText("selected AAPL", { exact: false })).toBeVisible();
  await expect(page.locator(".tv-lightweight-charts")).toBeAttached();
  await expect.poll(() => renderedLabels(page)).toContain(levelPrice.bias.AAPL.toFixed(2));
});

for (const scenario of [
  { module: "loop-positions", price: levelPrice.position, name: "position entry" },
  { module: "loop-orders", price: levelPrice.order, name: "order limit" },
] as const) {
  test(`Loop ${scenario.name} survives ticker switches`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockChartDesk(page);
    await page.goto(`/chart?module=${scenario.module}`);

    await expect(page.locator(".tv-lightweight-charts")).toBeVisible();
    await expect.poll(() => renderedLabels(page)).toContain(scenario.price.AAPL.toFixed(2));
    await page.getByRole("button", { name: /Select MSFT/ }).click();
    await expect.poll(() => renderedLabels(page)).toContain(scenario.price.MSFT.toFixed(2));
  });
}

test("compact overlay legend replaces indicator canvas labels without overflowing a narrow chart", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockChartDesk(page);
  await page.goto("/chart?module=bias");
  await page.getByRole("button", { name: "CHART" }).click();

  const legend = page.getByRole("list", { name: "Chart overlay legend" });
  await expect(legend).toBeVisible();
  await expect(legend).toContainText(`AAPL pivot ${levelPrice.bias.AAPL.toFixed(2)}`);
  await expect(legend).toContainText("EMA 50");
  expect(await renderedLabels(page)).not.toContain("EMA 50");

  const [chartBox, legendBox] = await Promise.all([
    page.locator(".tv-lightweight-charts").boundingBox(),
    legend.boundingBox(),
  ]);
  expect(chartBox).not.toBeNull();
  expect(legendBox).not.toBeNull();
  expect(legendBox!.width).toBeLessThanOrEqual(chartBox!.width);
  expect(legendBox!.y + legendBox!.height).toBeLessThanOrEqual(chartBox!.y + chartBox!.height);

  await page.getByRole("button", { name: "5M" }).click();
  await expect(legend).toContainText("VWAP");
  await expect(legend).toContainText("AVWAP");
  expect(await renderedLabels(page)).not.toContain("VWAP");
  expect(await renderedLabels(page)).not.toContain("AVWAP");
});
