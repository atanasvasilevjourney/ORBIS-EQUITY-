import type { ReactNode } from "react";
import type { ChartLevel } from "@/components/chart/TradingChart";
import type { ScreenerRow } from "@/components/scoreboard/ScoreboardRow";

export type EngineRow = {
  /** Orders and signals may share a ticker; selection is by row, not ticker. */
  id: string;
  symbol: string;
  companyName?: string;
  primary: ReactNode;
  secondary?: ReactNode;
  levels?: ChartLevel[];
  sessionDate?: string | null;
  referencePrice?: number | null;
  quote?: ScreenerRow;
};
