/** Shared earnings + news summary stats for cockpit tiles and /api/earnings-news. */

export type EarningsCalendarRow = {
  ticker: string;
  event_date: string;
  source?: string | null;
  confirmed?: boolean | null;
  eps_est?: number | null;
  eps_actual?: number | null;
  surprise_pct?: number | null;
  revenue_est?: number | null;
  revenue_actual?: number | null;
};

export type EarningsNewsSummary = {
  totalEarnings: number;
  reported: number;
  upcoming: number;
  beats: number;
  misses: number;
  avgSurprise: number;
  totalNews: number;
};

export function buildEarningsNewsSummary(
  earnings: {
    confirmed?: boolean | null;
    surprisePct?: number | null;
  }[],
  totalNews: number
): EarningsNewsSummary {
  const reported = earnings.filter((e) => e.confirmed);
  const upcoming = earnings.filter((e) => !e.confirmed);
  const beats = reported.filter((e) => e.surprisePct != null && e.surprisePct > 0);
  const misses = reported.filter((e) => e.surprisePct != null && e.surprisePct < 0);
  const withSurprise = reported.filter((e) => e.surprisePct != null);
  const avgSurprise =
    withSurprise.length > 0
      ? withSurprise.reduce((s, e) => s + (e.surprisePct ?? 0), 0) / withSurprise.length
      : 0;

  return {
    totalEarnings: earnings.length,
    reported: reported.length,
    upcoming: upcoming.length,
    beats: beats.length,
    misses: misses.length,
    avgSurprise: Math.round(avgSurprise * 10) / 10,
    totalNews,
  };
}

export function earningsSummaryWindowDays(days: number): { pastDate: string; futureDate: string; today: string } {
  const now = new Date();
  const pastDate = new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
  const futureDate = new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
  const today = now.toISOString().split("T")[0];
  return { pastDate, futureDate, today };
}