import { describe, expect, it } from "vitest";
import { blackScholesGreeks, blackScholesPrice } from "./blackScholes";
import { invert, mean, stdev } from "./math";
import { computeMetrics, maxDrawdown, simpleReturns } from "./metrics";
import { kellyWeights, maxSharpeWeights, normalizeLongOnly } from "./optimize";
import { parseAnalyzeRequest } from "./validate";

describe("math and pricing", () => {
  it("inverts a simple matrix", () => {
    const inv = invert([
      [4, 7],
      [2, 6],
    ]);
    expect(inv).not.toBeNull();
    expect(inv?.[0][0]).toBeCloseTo(0.6, 6);
  });

  it("prices a call above intrinsic and a put with negative delta", () => {
    const call = blackScholesPrice({
      spot: 100,
      strike: 100,
      timeYears: 1,
      rate: 0.05,
      dividendYield: 0,
      volatility: 0.2,
      right: "call",
    });
    const put = blackScholesGreeks({
      spot: 100,
      strike: 100,
      timeYears: 1,
      rate: 0.05,
      dividendYield: 0,
      volatility: 0.2,
      right: "put",
    });
    expect(call).toBeGreaterThan(5);
    expect(put.delta).toBeLessThan(0);
  });
});

describe("risk metrics", () => {
  it("computes a known drawdown", () => {
    const dd = maxDrawdown([100, 120, 90, 95, 130]);
    expect(dd.maxDrawdown).toBeCloseTo(90 / 120 - 1, 8);
  });

  it("reports positive Sharpe for a rising series", () => {
    const equity = Array.from({ length: 253 }, (_, i) => 100 * 1.0004 ** i);
    const returns = simpleReturns(equity);
    const { metrics } = computeMetrics({
      equity,
      dates: equity.map((_, i) => `2020-01-${String((i % 28) + 1).padStart(2, "0")}`),
      returns,
      riskFreeRate: 0.01,
    });
    expect(metrics.cagr).toBeGreaterThan(0);
    expect(metrics.sharpe).toBeGreaterThan(0);
    expect(mean(returns)).toBeGreaterThan(0);
    expect(stdev(returns)).toBeGreaterThan(0);
  });
});

describe("optimization and validation", () => {
  it("gives more Kelly weight to the higher excess-return asset", () => {
    const solution = kellyWeights([0.12, 0.04], [
      [0.04, 0.005],
      [0.005, 0.02],
    ], 0.03, 1, 0.8, true);
    expect(solution.weights[0]).toBeGreaterThan(solution.weights[1]);
  });

  it("keeps capped weights feasible", () => {
    const weights = normalizeLongOnly([0.9, 0.1], 0.35);
    expect(weights[0] + weights[1]).toBeCloseTo(1, 6);
    expect(Math.max(...weights)).toBeLessThanOrEqual(0.5 + 1e-9);
  });

  it("normalizes max-Sharpe weights", () => {
    const solution = maxSharpeWeights([0.1, 0.08, 0.05], [
      [0.04, 0.01, 0.0],
      [0.01, 0.03, 0.0],
      [0.0, 0.0, 0.02],
    ], 0.03, 0.7);
    const total = solution.weights.reduce((acc, value) => acc + value, 0);
    expect(total).toBeCloseTo(1, 6);
  });

  it("rejects an invalid ticker", () => {
    expect(() =>
      parseAnalyzeRequest({
        positions: [{ type: "equity", ticker: "AAPL;DROP", shares: 1 }],
      }),
    ).toThrow(/ticker/i);
  });
});
