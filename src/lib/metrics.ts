import {
  annualizeReturn,
  annualizeVol,
  correlation,
  excessKurtosis,
  mean,
  percentile,
  skewness,
  stdev,
} from "./math";
import type { DrawdownPoint, MetricSet } from "./types";

export function simpleReturns(prices: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < prices.length; i += 1) {
    const prev = prices[i - 1];
    out.push(prev === 0 ? 0 : prices[i] / prev - 1);
  }
  return out;
}

export function maxDrawdown(equity: number[]): {
  maxDrawdown: number;
  peakIndex: number;
  troughIndex: number;
  recoveryIndex: number | null;
  series: number[];
} {
  let peak = equity[0] ?? 1;
  let peakIndex = 0;
  let maxDd = 0;
  let maxPeak = 0;
  let maxTrough = 0;
  const series: number[] = [];
  for (let i = 0; i < equity.length; i += 1) {
    if (equity[i] >= peak) {
      peak = equity[i];
      peakIndex = i;
    }
    const dd = peak === 0 ? 0 : equity[i] / peak - 1;
    series.push(dd);
    if (dd < maxDd) {
      maxDd = dd;
      maxPeak = peakIndex;
      maxTrough = i;
    }
  }
  let recoveryIndex: number | null = null;
  const peakValue = equity[maxPeak] ?? 1;
  for (let i = maxTrough + 1; i < equity.length; i += 1) {
    if (equity[i] >= peakValue) {
      recoveryIndex = i;
      break;
    }
  }
  return { maxDrawdown: maxDd, peakIndex: maxPeak, troughIndex: maxTrough, recoveryIndex, series };
}

export function ulcerIndex(drawdowns: number[]): number {
  if (drawdowns.length === 0) return 0;
  const sq = drawdowns.reduce((acc, dd) => acc + dd * dd, 0) / drawdowns.length;
  return Math.sqrt(sq);
}

function downsideDeviation(returns: number[], mar = 0): number {
  const downside = returns.map((r) => Math.min(0, r - mar));
  return Math.sqrt(downside.reduce((acc, value) => acc + value * value, 0) / Math.max(1, returns.length));
}

function omegaRatio(returns: number[], threshold = 0): number {
  let gains = 0;
  let losses = 0;
  for (const r of returns) {
    if (r >= threshold) gains += r - threshold;
    else losses += threshold - r;
  }
  if (losses === 0) return gains > 0 ? 10 : 1;
  return gains / losses;
}

function capture(port: number[], bench: number[], side: "up" | "down"): number | null {
  const p: number[] = [];
  const b: number[] = [];
  for (let i = 0; i < Math.min(port.length, bench.length); i += 1) {
    if (side === "up" && bench[i] > 0) {
      p.push(port[i]);
      b.push(bench[i]);
    }
    if (side === "down" && bench[i] < 0) {
      p.push(port[i]);
      b.push(bench[i]);
    }
  }
  if (b.length < 5) return null;
  const benchMean = mean(b);
  if (benchMean === 0) return null;
  return mean(p) / benchMean;
}

export function regression(y: number[], x: number[]): {
  alpha: number;
  beta: number;
  rSquared: number;
  residualVol: number;
} {
  const n = Math.min(y.length, x.length);
  if (n < 5) return { alpha: 0, beta: 0, rSquared: 0, residualVol: 0 };
  const ys = y.slice(0, n);
  const xs = x.slice(0, n);
  const mx = mean(xs);
  const my = mean(ys);
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  const beta = sxx === 0 ? 0 : sxy / sxx;
  const alpha = my - beta * mx;
  const rSquared = sxx === 0 || syy === 0 ? 0 : (sxy * sxy) / (sxx * syy);
  const residuals = ys.map((value, i) => value - alpha - beta * xs[i]);
  return { alpha, beta, rSquared, residualVol: stdev(residuals) };
}

export function computeMetrics(args: {
  equity: number[];
  dates: string[];
  returns: number[];
  priceEquity?: number[];
  benchmarkReturns?: number[];
  riskFreeRate: number;
}): { metrics: MetricSet; drawdowns: number[] } {
  const { equity, dates, returns, riskFreeRate } = args;
  const totalReturn = equity.length > 1 ? equity[equity.length - 1] / equity[0] - 1 : 0;
  const years = Math.max(returns.length / 252, 1 / 252);
  const cagr = equity.length > 1 ? (equity[equity.length - 1] / equity[0]) ** (1 / years) - 1 : 0;
  const priceReturn =
    args.priceEquity && args.priceEquity.length > 1
      ? args.priceEquity[args.priceEquity.length - 1] / args.priceEquity[0] - 1
      : totalReturn;
  const vol = annualizeVol(stdev(returns));
  const downside = annualizeVol(downsideDeviation(returns, riskFreeRate / 252));
  const excessDaily = mean(returns) - riskFreeRate / 252;
  const sharpe = vol === 0 ? 0 : (annualizeReturn(mean(returns)) - riskFreeRate) / vol;
  const sortino = downside === 0 ? 0 : (annualizeReturn(mean(returns)) - riskFreeRate) / downside;
  const dd = maxDrawdown(equity);
  const calmar = dd.maxDrawdown === 0 ? 0 : cagr / Math.abs(dd.maxDrawdown);
  const bench = args.benchmarkReturns;
  const reg = bench ? regression(returns, bench) : null;
  const tracking =
    bench && bench.length === returns.length
      ? annualizeVol(stdev(returns.map((r, i) => r - bench[i])))
      : null;
  const active =
    bench && bench.length === returns.length ? returns.map((r, i) => r - bench[i]) : null;
  const informationRatio =
    active && tracking && tracking !== 0 ? annualizeReturn(mean(active)) / tracking : null;
  const treynor =
    reg && reg.beta !== 0 ? (annualizeReturn(mean(returns)) - riskFreeRate) / reg.beta : null;
  const metrics: MetricSet = {
    totalReturn,
    cagr,
    priceReturn,
    dividendContribution: totalReturn - priceReturn,
    volatility: vol,
    downsideDeviation: downside,
    sharpe,
    sortino,
    calmar,
    omega: omegaRatio(returns),
    treynor,
    informationRatio,
    alpha: reg ? annualizeReturn(reg.alpha) : null,
    beta: reg ? reg.beta : null,
    rSquared: reg ? reg.rSquared : null,
    trackingError: tracking,
    maxDrawdown: dd.maxDrawdown,
    maxDrawdownStart: dates[dd.peakIndex] ?? null,
    maxDrawdownTrough: dates[dd.troughIndex] ?? null,
    maxDrawdownRecovery: dd.recoveryIndex === null ? null : dates[dd.recoveryIndex] ?? null,
    ulcerIndex: ulcerIndex(dd.series),
    var95: -percentile(returns, 0.05),
    var99: -percentile(returns, 0.01),
    cvar95: -mean(returns.filter((r) => r <= percentile(returns, 0.05))),
    cvar99: -mean(returns.filter((r) => r <= percentile(returns, 0.01))),
    skewness: skewness(returns),
    excessKurtosis: excessKurtosis(returns),
    winRate: returns.filter((r) => r > 0).length / Math.max(1, returns.length),
    bestDay: returns.length ? Math.max(...returns) : 0,
    worstDay: returns.length ? Math.min(...returns) : 0,
    upsideCapture: bench ? capture(returns, bench, "up") : null,
    downsideCapture: bench ? capture(returns, bench, "down") : null,
  };
  void excessDaily;
  void correlation;
  return { metrics, drawdowns: dd.series };
}

export function buildCurve(
  dates: string[],
  equity: number[],
  benchmark: number[],
  drawdowns: number[],
): DrawdownPoint[] {
  const e0 = equity[0] || 1;
  const b0 = benchmark[0] || 1;
  return dates.map((date, i) => ({
    date,
    equity: equity[i] / e0,
    drawdown: drawdowns[i] ?? 0,
    benchmark: (benchmark[i] ?? b0) / b0,
  }));
}
