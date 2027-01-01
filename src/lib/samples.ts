import type { PortfolioInput } from "./types";

export const SAMPLE_PORTFOLIOS: PortfolioInput[] = [
  {
    name: "Balanced core",
    cash: 8000,
    benchmark: "SPY",
    lookbackYears: 5,
    positions: [
      { type: "equity", ticker: "VTI", shares: 40 },
      { type: "equity", ticker: "VXUS", shares: 35 },
      { type: "equity", ticker: "BND", shares: 50 },
      { type: "equity", ticker: "SCHD", shares: 30 },
      { type: "equity", ticker: "GLD", shares: 8 },
    ],
  },
  {
    name: "Quality growth",
    cash: 4000,
    benchmark: "SPY",
    lookbackYears: 5,
    positions: [
      { type: "equity", ticker: "AAPL", shares: 18 },
      { type: "equity", ticker: "MSFT", shares: 12 },
      { type: "equity", ticker: "GOOGL", shares: 14 },
      { type: "equity", ticker: "AMZN", shares: 10 },
      { type: "equity", ticker: "JNJ", shares: 16 },
      { type: "equity", ticker: "JPM", shares: 12 },
    ],
  },
  {
    name: "Income and ballast",
    cash: 12000,
    benchmark: "SPY",
    lookbackYears: 5,
    positions: [
      { type: "equity", ticker: "SCHD", shares: 45 },
      { type: "equity", ticker: "VYM", shares: 30 },
      { type: "equity", ticker: "BND", shares: 70 },
      { type: "equity", ticker: "XLU", shares: 25 },
      { type: "equity", ticker: "PG", shares: 12 },
    ],
  },
];
