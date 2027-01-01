import { blackScholesGreeks, yearsUntil } from "./blackScholes";
import { fetchRiskFreeRate } from "./market/fred";
import { mapPool } from "./market/cache";
import {
  fetchFundamentals,
  fetchHistory,
  fetchOptionChainForExpiry,
} from "./market/yahoo";
import {
  correlation,
  dot,
  invert,
  matVec,
  mean,
  mulberry32,
  percentile,
  portfolioVol,
  randNormal,
  stdev,
  sum,
} from "./math";
import { buildCurve, computeMetrics, simpleReturns } from "./metrics";
import {
  estimateMoments,
  kellyWeights,
  maxSharpeWeights,
  normalizeLongOnly,
  minVarianceWeights,
  riskParityWeights,
} from "./optimize";
import { ratePortfolio } from "./rating";
import type {
  AnalyzeRequest,
  AnalyzeResult,
  CompareRequest,
  CompareResult,
  Fundamentals,
  HistorySeries,
  HoldingSnapshot,
  NamedWeight,
  OptionPositionInput,
  OptionRight,
  PositionSide,
} from "./types";

const FACTOR_PROXIES = [
  { factor: "Market", proxy: "SPY", note: "Broad US equity beta" },
  { factor: "Size", proxy: "IWM", note: "Small-cap minus large-cap tilt versus SPY" },
  { factor: "Value", proxy: "IWD", note: "Value versus growth, paired with IWF" },
  { factor: "Growth", proxy: "IWF", note: "Growth sleeve used in the value spread" },
  { factor: "Momentum", proxy: "MTUM", note: "Intermediate-term momentum" },
  { factor: "Duration", proxy: "TLT", note: "Long Treasury prices, inverse to yields" },
  { factor: "US dollar", proxy: "UUP", note: "Trade-weighted dollar" },
  { factor: "Oil", proxy: "USO", note: "Crude oil" },
  { factor: "Gold", proxy: "GLD", note: "Gold bullion proxy" },
] as const;

const DISCLAIMER =
  "Educational portfolio analytics only. Quotes are delayed public market data, option marks may be model-based, and nothing here is investment advice.";

interface ResolvedEquity {
  kind: "equity";
  ticker: string;
  shares: number;
  history: HistorySeries;
  fundamentals: Fundamentals | null;
}

interface ResolvedOption {
  kind: "option";
  input: OptionPositionInput;
  side: PositionSide;
  signedContracts: number;
  history: HistorySeries;
  fundamentals: Fundamentals | null;
  mark: number;
  greeks: ReturnType<typeof blackScholesGreeks>;
  pricingSource: string;
  modelVol: number;
  dividendYield: number;
}

function alignHistories(series: HistorySeries[]): { dates: string[]; closes: Record<string, number[]>; adj: Record<string, number[]> } {
  const maps = series.map((item) => ({
    ticker: item.ticker,
    close: new Map(item.bars.map((bar) => [bar.date, bar.close])),
    adj: new Map(item.bars.map((bar) => [bar.date, bar.adjClose])),
  }));
  const dates = series[0].bars
    .map((bar) => bar.date)
    .filter((date) => maps.every((item) => item.close.has(date) && item.adj.has(date)));
  const closes: Record<string, number[]> = {};
  const adj: Record<string, number[]> = {};
  for (const item of maps) {
    closes[item.ticker] = dates.map((date) => item.close.get(date) as number);
    adj[item.ticker] = dates.map((date) => item.adj.get(date) as number);
  }
  return { dates, closes, adj };
}

function trailingDividendYield(history: HistorySeries): number {
  const cutoff = history.bars[Math.max(0, history.bars.length - 252)]?.date ?? history.bars[0].date;
  const paid = history.dividends.filter((event) => event.date >= cutoff).reduce((acc, event) => acc + event.amount, 0);
  return history.price > 0 ? paid / history.price : 0;
}

function trailingIncome(history: HistorySeries, shares: number): number {
  const cutoff = history.bars[Math.max(0, history.bars.length - 252)]?.date ?? history.bars[0].date;
  return history.dividends.filter((event) => event.date >= cutoff).reduce((acc, event) => acc + event.amount, 0) * shares;
}

function realizedVol(closes: number[], window = 60): number {
  const slice = closes.slice(Math.max(0, closes.length - window));
  return Math.max(0.08, stdev(simpleReturns(slice)) * Math.sqrt(252));
}

function midPrice(bid: number | null, ask: number | null, last: number | null): number | null {
  if (bid != null && ask != null && bid > 0 && ask > 0) return (bid + ask) / 2;
  if (last != null && last > 0) return last;
  return null;
}

async function resolveOption(
  input: OptionPositionInput,
  history: HistorySeries,
  fundamentals: Fundamentals | null,
  rate: number,
): Promise<ResolvedOption> {
  const side = input.side ?? "long";
  const signedContracts = (side === "short" ? -1 : 1) * Math.abs(input.contracts);
  const t = yearsUntil(input.expiry);
  if (t <= 0) throw new Error(`${input.underlying} ${input.expiry} option is already expired.`);
  const dividendYield = fundamentals?.dividendYield ?? trailingDividendYield(history);
  let modelVol = input.impliedVolatility ?? realizedVol(history.bars.map((bar) => bar.close));
  let mark: number | null = null;
  let pricingSource = "Black-Scholes with realized volatility";
  try {
    const chain = await fetchOptionChainForExpiry(input.underlying, input.expiry);
    const match = chain.find(
      (row) => row.right === input.right && Math.abs(row.strike - input.strike) < 0.011,
    );
    if (match) {
      mark = midPrice(match.bid, match.ask, match.lastPrice);
      if (match.impliedVolatility && match.impliedVolatility > 0.03 && match.impliedVolatility < 2.5) {
        modelVol = input.impliedVolatility ?? match.impliedVolatility;
      }
      if (mark != null) pricingSource = "Listed option mid or last, Greeks from implied volatility";
    }
  } catch {
    // Model price is the fallback when the chain is missing.
  }
  const greeks = blackScholesGreeks({
    spot: history.price,
    strike: input.strike,
    timeYears: t,
    rate,
    dividendYield,
    volatility: modelVol,
    right: input.right,
  });
  if (mark == null) mark = greeks.price;
  return {
    kind: "option",
    input,
    side,
    signedContracts,
    history,
    fundamentals,
    mark,
    greeks: { ...greeks, price: mark },
    pricingSource,
    modelVol,
    dividendYield,
  };
}

function optionPath(
  option: ResolvedOption,
  dates: string[],
  spots: number[],
  rate: number,
): number[] {
  return dates.map((date, i) => {
    const t = yearsUntil(option.input.expiry, new Date(`${date}T21:00:00Z`));
    const window = spots.slice(Math.max(0, i - 60), i + 1);
    const vol = window.length > 10 ? realizedVol(window) : option.modelVol;
    return blackScholesGreeks({
      spot: spots[i],
      strike: option.input.strike,
      timeYears: Math.max(t, 0),
      rate,
      dividendYield: option.dividendYield,
      volatility: vol,
      right: option.input.right,
    }).price;
  });
}

function herfindahl(weights: number[]): number {
  return weights.reduce((acc, weight) => acc + weight * weight, 0);
}

function namedWeights(rows: Array<{ key: string; label: string; weight: number }>): NamedWeight[] {
  return rows
    .filter((row) => Math.abs(row.weight) > 1e-6)
    .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));
}

function multiFactorBetas(
  y: number[],
  factors: number[][],
): Array<{ beta: number; tStat: number }> {
  const n = y.length;
  const k = factors.length;
  if (n < k + 8) return factors.map(() => ({ beta: 0, tStat: 0 }));
  const X = y.map((_, i) => [1, ...factors.map((factor) => factor[i])]);
  const gram = Array.from({ length: k + 1 }, (_, i) =>
    Array.from({ length: k + 1 }, (_, j) => {
      let acc = 0;
      for (let r = 0; r < n; r += 1) acc += X[r][i] * X[r][j];
      return acc;
    }),
  );
  const inv = invert(gram);
  if (!inv) return factors.map(() => ({ beta: 0, tStat: 0 }));
  const Xty = Array.from({ length: k + 1 }, (_, i) => {
    let acc = 0;
    for (let r = 0; r < n; r += 1) acc += X[r][i] * y[r];
    return acc;
  });
  const coef = matVec(inv, Xty);
  const fitted = X.map((row) => row.reduce((acc, value, i) => acc + value * coef[i], 0));
  const resid = y.map((value, i) => value - fitted[i]);
  const sigma2 = resid.reduce((acc, value) => acc + value * value, 0) / Math.max(1, n - k - 1);
  return factors.map((_, i) => {
    const se = Math.sqrt(Math.max(inv[i + 1][i + 1] * sigma2, 1e-16));
    return { beta: coef[i + 1], tStat: se === 0 ? 0 : coef[i + 1] / se };
  });
}

function simulatePotentialDrawdown(
  dailyReturns: number[],
  paths: number,
  horizon = 252,
): { median: number; p95: number; p99: number } {
  const mu = mean(dailyReturns);
  const sigma = Math.max(stdev(dailyReturns), 1e-6);
  const rng = mulberry32(42);
  const maxDds: number[] = [];
  for (let p = 0; p < paths; p += 1) {
    let equity = 1;
    let peak = 1;
    let maxDd = 0;
    for (let t = 0; t < horizon; t += 1) {
      const shock = dailyReturns[Math.floor(rng() * dailyReturns.length)] ?? mu + sigma * randNormal(rng);
      equity *= 1 + shock;
      if (equity > peak) peak = equity;
      const dd = equity / peak - 1;
      if (dd < maxDd) maxDd = dd;
    }
    maxDds.push(maxDd);
  }
  return {
    median: percentile(maxDds, 0.5),
    p95: percentile(maxDds, 0.05),
    p99: percentile(maxDds, 0.01),
  };
}

export async function analyzePortfolio(request: AnalyzeRequest): Promise<AnalyzeResult> {
  const warnings: string[] = [];
  const lookbackYears = request.lookbackYears ?? 5;
  const benchmark = request.benchmark ?? "SPY";
  const rfInfo =
    request.riskFreeRate == null
      ? await fetchRiskFreeRate()
      : { rate: request.riskFreeRate, source: "User-supplied risk-free rate" };

  const equityInputs = request.positions.filter((position) => position.type === "equity");
  const optionInputs = request.positions.filter((position) => position.type === "option");
  const tickers = Array.from(
    new Set([
      ...equityInputs.map((position) => position.ticker),
      ...optionInputs.map((position) => position.underlying),
      benchmark,
      ...FACTOR_PROXIES.map((factor) => factor.proxy),
    ]),
  );

  const histories = await mapPool(tickers, 5, async (ticker) => {
    try {
      return await fetchHistory(ticker, lookbackYears);
    } catch (error) {
      if (FACTOR_PROXIES.some((factor) => factor.proxy === ticker) && ticker !== benchmark) {
        warnings.push(`Factor proxy ${ticker} was unavailable and was skipped.`);
        return null;
      }
      throw error;
    }
  });
  const historyMap = new Map<string, HistorySeries>();
  histories.forEach((history, index) => {
    if (history) historyMap.set(tickers[index], history);
  });

  const fundamentalTickers = Array.from(
    new Set([
      ...equityInputs.map((position) => position.ticker),
      ...optionInputs.map((position) => position.underlying),
    ]),
  );
  const fundamentalsList =
    request.includeFundamentals === false
      ? []
      : await mapPool(fundamentalTickers, 4, async (ticker) => {
          try {
            return await fetchFundamentals(ticker);
          } catch {
            warnings.push(`Fundamentals for ${ticker} were unavailable.`);
            return null;
          }
        });
  const fundamentalsMap = new Map<string, Fundamentals>();
  fundamentalsList.forEach((item) => {
    if (item) fundamentalsMap.set(item.ticker, item);
  });

  const resolvedOptions: ResolvedOption[] = [];
  for (const input of optionInputs) {
    const history = historyMap.get(input.underlying);
    if (!history) throw new Error(`No history for option underlying ${input.underlying}.`);
    resolvedOptions.push(
      await resolveOption(input, history, fundamentalsMap.get(input.underlying) ?? null, rfInfo.rate),
    );
  }

  const provisionalEquities = equityInputs.map((input) => {
    const history = historyMap.get(input.ticker);
    if (!history) throw new Error(`No history for ${input.ticker}.`);
    return { input, history, fundamentals: fundamentalsMap.get(input.ticker) ?? null };
  });

  const optionValue = resolvedOptions.reduce(
    (acc, option) => acc + option.signedContracts * 100 * option.mark,
    0,
  );
  const cash = request.cash ?? 0;
  const equitySpotValue = provisionalEquities.reduce((acc, item) => {
    if (item.input.shares != null) return acc + item.input.shares * item.history.price;
    return acc;
  }, 0);
  const weightBudget = provisionalEquities
    .filter((item) => item.input.shares == null && item.input.weight != null)
    .reduce((acc, item) => acc + (item.input.weight ?? 0), 0);
  let marketValueGuess = cash + equitySpotValue + optionValue;
  if (weightBudget > 0) {
    if (provisionalEquities.some((item) => item.input.shares != null)) {
      marketValueGuess = Math.max(marketValueGuess, 1);
    } else {
      marketValueGuess = Math.max(cash + optionValue, 1) / Math.max(1e-6, 1 - Math.min(weightBudget, 0.95));
    }
  }
  if (marketValueGuess <= 0) marketValueGuess = 100000;

  const resolvedEquities: ResolvedEquity[] = provisionalEquities.map((item) => {
    const shares =
      item.input.shares != null
        ? item.input.shares
        : ((item.input.weight ?? 0) * marketValueGuess) / item.history.price;
    return {
      kind: "equity",
      ticker: item.input.ticker,
      shares,
      history: item.history,
      fundamentals: item.fundamentals,
    };
  });

  const bookHistories = [
    ...resolvedEquities.map((item) => item.history),
    ...resolvedOptions.map((item) => item.history),
    historyMap.get(benchmark) as HistorySeries,
  ];
  const uniqueBook = Array.from(new Map(bookHistories.map((item) => [item.ticker, item])).values());
  const aligned = alignHistories(uniqueBook);
  if (aligned.dates.length < 60) throw new Error("Not enough overlapping history to analyze this portfolio.");

  const optionMarks = resolvedOptions.map((option) =>
    optionPath(option, aligned.dates, aligned.closes[option.history.ticker], rfInfo.rate),
  );

  const equityCurve: number[] = [];
  const priceCurve: number[] = [];
  for (let i = 0; i < aligned.dates.length; i += 1) {
    let equity = cash;
    let priceOnly = cash;
    for (const holding of resolvedEquities) {
      equity += holding.shares * aligned.adj[holding.ticker][i];
      priceOnly += holding.shares * aligned.closes[holding.ticker][i];
    }
    resolvedOptions.forEach((option, idx) => {
      const value = option.signedContracts * 100 * optionMarks[idx][i];
      equity += value;
      priceOnly += value;
    });
    equityCurve.push(equity);
    priceCurve.push(priceOnly);
  }

  const returns = simpleReturns(equityCurve);
  const benchAdj = aligned.adj[benchmark];
  const benchCurve = benchAdj;
  const benchReturns = simpleReturns(benchCurve);
  const { metrics, drawdowns } = computeMetrics({
    equity: equityCurve,
    dates: aligned.dates,
    returns,
    priceEquity: priceCurve,
    benchmarkReturns: benchReturns,
    riskFreeRate: rfInfo.rate,
  });

  const lastEquity = equityCurve[equityCurve.length - 1];
  const holdings: HoldingSnapshot[] = [];
  for (const holding of resolvedEquities) {
    const marketValue = holding.shares * holding.history.price;
    const income = trailingIncome(holding.history, holding.shares);
    holdings.push({
      id: `eq-${holding.ticker}`,
      kind: "equity",
      label: holding.history.name,
      ticker: holding.ticker,
      quantity: holding.shares,
      price: holding.history.price,
      marketValue,
      weight: lastEquity === 0 ? 0 : marketValue / lastEquity,
      deltaExposure: marketValue,
      sector:
        holding.fundamentals?.sector ??
        (holding.fundamentals?.quoteType === "ETF" || holding.history.quoteType === "ETF" ? "ETF" : "Unclassified"),
      dividendYield: holding.fundamentals?.dividendYield ?? trailingDividendYield(holding.history),
      annualIncome: income,
      marketCap: holding.fundamentals?.marketCap ?? null,
      totalAssets: holding.fundamentals?.totalAssets ?? null,
    });
  }
  const optionRows: AnalyzeResult["options"] = [];
  resolvedOptions.forEach((option) => {
    const marketValue = option.signedContracts * 100 * option.mark;
    const deltaExposure = option.signedContracts * 100 * option.greeks.delta * option.history.price;
    holdings.push({
      id: `opt-${option.input.underlying}-${option.input.right}-${option.input.strike}-${option.input.expiry}`,
      kind: "option",
      label: `${option.side} ${option.input.underlying} ${option.input.expiry} ${option.input.strike} ${option.input.right}`,
      ticker: option.input.underlying,
      quantity: option.signedContracts,
      price: option.mark,
      marketValue,
      weight: lastEquity === 0 ? 0 : marketValue / lastEquity,
      deltaExposure,
      sector: option.fundamentals?.sector ?? "Options",
      dividendYield: null,
      annualIncome: 0,
      marketCap: option.fundamentals?.marketCap ?? null,
      totalAssets: option.fundamentals?.totalAssets ?? null,
    });
    optionRows.push({
      label: `${option.input.underlying} ${option.input.expiry} ${option.input.strike} ${option.input.right}`,
      underlying: option.input.underlying,
      right: option.input.right as OptionRight,
      strike: option.input.strike,
      expiry: option.input.expiry,
      contracts: option.signedContracts,
      side: option.side,
      mark: option.mark,
      marketValue,
      greeks: option.greeks,
      pricingSource: option.pricingSource,
    });
  });
  if (cash > 0) {
    holdings.push({
      id: "cash",
      kind: "cash",
      label: "Cash",
      ticker: "CASH",
      quantity: cash,
      price: 1,
      marketValue: cash,
      weight: lastEquity === 0 ? 0 : cash / lastEquity,
      deltaExposure: 0,
      sector: "Cash",
      dividendYield: rfInfo.rate,
      annualIncome: cash * rfInfo.rate,
      marketCap: null,
      totalAssets: null,
    });
  }

  const investedHoldings = holdings.filter((holding) => holding.kind !== "cash");
  const absWeights = investedHoldings.map((holding) => Math.abs(holding.weight));
  const hhi = herfindahl(absWeights.map((weight) => weight / Math.max(sum(absWeights), 1e-9)));
  const sectorMap = new Map<string, number>();
  for (const holding of holdings) {
    const sector = holding.sector ?? "Unclassified";
    sectorMap.set(sector, (sectorMap.get(sector) ?? 0) + holding.weight);
  }
  const assetMap = new Map<string, number>([
    ["Equity", holdings.filter((h) => h.kind === "equity").reduce((acc, h) => acc + h.weight, 0)],
    ["Options", holdings.filter((h) => h.kind === "option").reduce((acc, h) => acc + h.weight, 0)],
    ["Cash", holdings.filter((h) => h.kind === "cash").reduce((acc, h) => acc + h.weight, 0)],
  ]);

  const corrLabels = resolvedEquities.map((holding) => holding.ticker);
  const corrSeries = resolvedEquities.map((holding) => simpleReturns(aligned.adj[holding.ticker]));
  const corrMatrix = corrLabels.map((_, i) =>
    corrLabels.map((__, j) => (i === j ? 1 : correlation(corrSeries[i], corrSeries[j]))),
  );

  const assetReturnSeries = resolvedEquities.map((holding) => simpleReturns(aligned.adj[holding.ticker]));
  const currentWeights = resolvedEquities.map((holding) => {
    const mv = holding.shares * holding.history.price;
    const risky = resolvedEquities.reduce((acc, item) => acc + item.shares * item.history.price, 0);
    return risky === 0 ? 0 : mv / risky;
  });
  let riskContribution: NamedWeight[] = [];
  if (assetReturnSeries.length > 0 && assetReturnSeries[0].length > 20) {
    const moments = estimateMoments({
      keys: corrLabels,
      labels: corrLabels,
      dailyReturns: assetReturnSeries,
      riskFreeRate: rfInfo.rate,
    });
    const sigmaW = matVec(moments.covAnnual, currentWeights);
    const portVar = Math.max(
      currentWeights.reduce((acc, weight, i) => acc + weight * sigmaW[i], 0),
      1e-12,
    );
    riskContribution = namedWeights(
      corrLabels.map((ticker, i) => ({
        key: ticker,
        label: ticker,
        weight: (currentWeights[i] * sigmaW[i]) / portVar,
      })),
    );
  }

  const factorHistories = FACTOR_PROXIES.map((factor) => historyMap.get(factor.proxy)).filter(
    (item): item is HistorySeries => Boolean(item),
  );
  const portfolioHistory: HistorySeries = {
    ticker: "__PORT__",
    currency: "USD",
    name: "Portfolio",
    price: lastEquity,
    bars: aligned.dates.map((date, i) => ({ date, close: equityCurve[i], adjClose: equityCurve[i] })),
    dividends: [],
    quoteType: "PORTFOLIO",
  };
  const factorAligned = alignHistories([portfolioHistory, ...factorHistories]);
  const portRets = simpleReturns(factorAligned.adj.__PORT__);
  const factorReturnMap = new Map<string, number[]>();
  for (const factor of factorHistories) {
    factorReturnMap.set(factor.ticker, simpleReturns(factorAligned.adj[factor.ticker]));
  }
  const spyRets = factorReturnMap.get("SPY") ?? benchReturns;
  const iwm = factorReturnMap.get("IWM");
  const iwd = factorReturnMap.get("IWD");
  const iwf = factorReturnMap.get("IWF");
  const mtum = factorReturnMap.get("MTUM");
  const tlt = factorReturnMap.get("TLT");
  const uup = factorReturnMap.get("UUP");
  const uso = factorReturnMap.get("USO");
  const gld = factorReturnMap.get("GLD");
  const factorCols: number[][] = [spyRets];
  const factorMeta = [{ factor: "Market", proxy: "SPY", contribution: "Broad equity beta" }];
  if (iwm) {
    factorCols.push(iwm.map((value, i) => value - spyRets[i]));
    factorMeta.push({ factor: "Size", proxy: "IWM-SPY", contribution: "Small versus large" });
  }
  if (iwd && iwf) {
    factorCols.push(iwd.map((value, i) => value - iwf[i]));
    factorMeta.push({ factor: "Value", proxy: "IWD-IWF", contribution: "Value versus growth" });
  }
  if (mtum) {
    factorCols.push(mtum.map((value, i) => value - spyRets[i]));
    factorMeta.push({ factor: "Momentum", proxy: "MTUM-SPY", contribution: "Momentum tilt" });
  }
  if (tlt) {
    factorCols.push(tlt);
    factorMeta.push({ factor: "Duration", proxy: "TLT", contribution: "Long-rate sensitivity via Treasury prices" });
  }
  if (uup) {
    factorCols.push(uup);
    factorMeta.push({ factor: "US dollar", proxy: "UUP", contribution: "Dollar sensitivity" });
  }
  if (uso) {
    factorCols.push(uso);
    factorMeta.push({ factor: "Oil", proxy: "USO", contribution: "Crude sensitivity" });
  }
  if (gld) {
    factorCols.push(gld);
    factorMeta.push({ factor: "Gold", proxy: "GLD", contribution: "Gold sensitivity" });
  }
  const betas = multiFactorBetas(portRets, factorCols);
  const factors = factorMeta.map((meta, i) => ({
    factor: meta.factor,
    proxy: meta.proxy,
    beta: betas[i]?.beta ?? 0,
    tStat: betas[i]?.tStat ?? 0,
    contribution: meta.contribution,
  }));
  const durationBeta = factors.find((row) => row.factor === "Duration")?.beta ?? 0;
  const marketBeta = metrics.beta;
  const rateShock100bp = durationBeta * -0.08;
  const optionDeltaValue = holdings
    .filter((holding) => holding.kind === "option")
    .reduce((acc, holding) => acc + holding.deltaExposure, 0);
  const equityShockMinus10 =
    lastEquity === 0
      ? 0
      : (-0.1 * (holdings.filter((h) => h.kind === "equity").reduce((acc, h) => acc + h.marketValue, 0) + optionDeltaValue)) /
        lastEquity;
  const optionVega = resolvedOptions.reduce(
    (acc, option) => acc + option.signedContracts * 100 * option.greeks.vega,
    0,
  );
  const volShockPlus5 = lastEquity === 0 ? 0 : (optionVega * 5) / lastEquity;

  const stressWindows = [
    { name: "COVID crash", start: "2020-02-19", end: "2020-03-23", description: "Pandemic equity shock" },
    { name: "2022 rate shock", start: "2022-01-03", end: "2022-10-12", description: "Inflation and tightening drawdown" },
  ];
  const scenarios = [
    {
      name: "Equity -10%",
      description: "Instantaneous delta shock to stocks and options",
      estimatedReturn: equityShockMinus10,
    },
    {
      name: "Rates +100 bp",
      description: "Mapped through the portfolio's TLT duration beta",
      estimatedReturn: rateShock100bp,
    },
    {
      name: "Implied vol +5 pts",
      description: "Option vega only; stocks unchanged",
      estimatedReturn: volShockPlus5,
    },
  ];
  for (const window of stressWindows) {
    const startIdx = aligned.dates.findIndex((date) => date >= window.start);
    const endIdx = aligned.dates.findIndex((date) => date >= window.end);
    if (startIdx >= 0 && endIdx > startIdx) {
      scenarios.push({
        name: window.name,
        description: window.description,
        estimatedReturn: equityCurve[endIdx] / equityCurve[startIdx] - 1,
      });
    }
  }

  const sim = simulatePotentialDrawdown(returns, request.monteCarloPaths ?? 1200, 252);
  const potentialDrawdown = {
    historicalMaxDrawdown: metrics.maxDrawdown,
    monteCarloMedian: sim.median,
    monteCarloP95: sim.p95,
    monteCarloP99: sim.p99,
    horizonDays: 252,
    paths: request.monteCarloPaths ?? 1200,
    interpretation:
      "Potential drawdown is the bootstrap distribution of one-year peak-to-trough loss. The 95% figure is the loss exceeded in only 5% of resampled paths.",
  };

  let optimization: AnalyzeResult["optimization"] = null;
  if (request.includeOptimization !== false && resolvedEquities.length > 0) {
    const moments = estimateMoments({
      keys: corrLabels,
      labels: resolvedEquities.map((holding) => holding.history.name),
      dailyReturns: assetReturnSeries,
      riskFreeRate: rfInfo.rate,
    });
    const maxWeight = resolvedEquities.length === 1 ? 1 : 0.35;
    const rawHalfKelly = kellyWeights(moments.mu, moments.covAnnual, rfInfo.rate, 0.5, maxWeight, true);
    const blended = rawHalfKelly.weights.map((weight, i) => 0.65 * weight + 0.35 * (currentWeights[i] ?? 0));
    const halfKellyWeights = normalizeLongOnly(blended, maxWeight);
    const blendedReturn = dot(halfKellyWeights, moments.mu);
    const blendedVol = portfolioVol(halfKellyWeights, moments.covAnnual);
    const halfKelly = {
      ...rawHalfKelly,
      weights: halfKellyWeights,
      cashWeight: 0,
      expectedReturn: blendedReturn,
      expectedVolatility: blendedVol,
      expectedSharpe: blendedVol === 0 ? 0 : (blendedReturn - rfInfo.rate) / blendedVol,
    };
    const fullKelly = kellyWeights(moments.mu, moments.covAnnual, rfInfo.rate, 1, maxWeight, true);
    const sharpe = maxSharpeWeights(moments.mu, moments.covAnnual, rfInfo.rate, maxWeight);
    const minVar = minVarianceWeights(moments.covAnnual, moments.mu, rfInfo.rate, maxWeight);
    const parity = riskParityWeights(moments.covAnnual, moments.mu, rfInfo.rate, maxWeight);
    const targetWeights = namedWeights(
      corrLabels.map((ticker, i) => ({
        key: ticker,
        label: ticker,
        weight: halfKelly.weights[i] ?? 0,
      })),
    );
    optimization = {
      method: "Half-Kelly with Bayes-Stein means and shrunk covariance",
      fraction: 0.5,
      notes: [
        "Full Kelly maximises long-run growth but is sensitive to estimation error, so the rebalance starts from half-Kelly.",
        "The recommended trade list blends 65% half-Kelly with 35% of the current equity weights so the rebalance stays investable.",
        "Expected returns are shrunk toward the cross-sectional average; covariance is shrunk toward a constant-correlation target.",
        "Long-only, fully invested or cash residual, with a 35% single-name cap.",
        "If only a few names have positive shrunk excess returns, the cap can push those survivors toward equal weight.",
        resolvedOptions.length > 0
          ? "Kelly targets apply to the equity sleeve. Option notionals stay as entered; review delta after the equity rebalance."
          : "Weights are capital weights of the equity sleeve.",
      ],
      targetWeights,
      cashWeight: halfKelly.cashWeight,
      expectedReturn: halfKelly.expectedReturn,
      expectedVolatility: halfKelly.expectedVolatility,
      expectedSharpe: halfKelly.expectedSharpe,
      trades: corrLabels.map((ticker, i) => {
        const currentWeight = currentWeights[i] ?? 0;
        const targetWeight = halfKelly.weights[i] ?? 0;
        const deltaWeight = targetWeight - currentWeight;
        return {
          ticker,
          currentWeight,
          targetWeight,
          deltaWeight,
          action: Math.abs(deltaWeight) < 0.01 ? "hold" : deltaWeight > 0 ? "buy" : "sell",
        };
      }),
      alternatives: [
        {
          method: "Full Kelly",
          expectedReturn: fullKelly.expectedReturn,
          expectedVolatility: fullKelly.expectedVolatility,
          expectedSharpe: fullKelly.expectedSharpe,
          weights: namedWeights(corrLabels.map((ticker, i) => ({ key: ticker, label: ticker, weight: fullKelly.weights[i] }))),
        },
        {
          method: "Raw half-Kelly",
          expectedReturn: rawHalfKelly.expectedReturn,
          expectedVolatility: rawHalfKelly.expectedVolatility,
          expectedSharpe: rawHalfKelly.expectedSharpe,
          weights: namedWeights(corrLabels.map((ticker, i) => ({ key: ticker, label: ticker, weight: rawHalfKelly.weights[i] }))),
        },
        {
          method: "Maximum Sharpe",
          expectedReturn: sharpe.expectedReturn,
          expectedVolatility: sharpe.expectedVolatility,
          expectedSharpe: sharpe.expectedSharpe,
          weights: namedWeights(corrLabels.map((ticker, i) => ({ key: ticker, label: ticker, weight: sharpe.weights[i] }))),
        },
        {
          method: "Minimum variance",
          expectedReturn: minVar.expectedReturn,
          expectedVolatility: minVar.expectedVolatility,
          expectedSharpe: minVar.expectedSharpe,
          weights: namedWeights(corrLabels.map((ticker, i) => ({ key: ticker, label: ticker, weight: minVar.weights[i] }))),
        },
        {
          method: "Risk parity",
          expectedReturn: parity.expectedReturn,
          expectedVolatility: parity.expectedVolatility,
          expectedSharpe: parity.expectedSharpe,
          weights: namedWeights(corrLabels.map((ticker, i) => ({ key: ticker, label: ticker, weight: parity.weights[i] }))),
        },
      ],
    };
  }

  if (resolvedOptions.length > 0) {
    warnings.push("Option history is reconstructed with Black-Scholes marks, so path results are model-based.");
  }
  warnings.push("Public quotes can be delayed. Use the figures for analysis, not order routing.");

  const trailingDividendIncome = holdings
    .filter((holding) => holding.kind === "equity")
    .reduce((acc, holding) => acc + holding.annualIncome, 0);
  const cashIncome = cash * rfInfo.rate;
  const resultWithoutRating: Omit<AnalyzeResult, "rating"> = {
    asOf: new Date().toISOString(),
    dataSource: "Yahoo Finance public quotes and history; FRED Treasury rates",
    delayedQuotes: true,
    disclaimer: DISCLAIMER,
    portfolio: {
      name: request.name ?? "Portfolio",
      marketValue: lastEquity,
      cash,
      benchmark,
      lookbackYears,
      startDate: aligned.dates[0],
      endDate: aligned.dates[aligned.dates.length - 1],
      observations: returns.length,
      riskFreeRate: rfInfo.rate,
      riskFreeSource: rfInfo.source,
    },
    holdings,
    allocation: {
      byHolding: namedWeights(holdings.map((holding) => ({ key: holding.id, label: holding.ticker, weight: holding.weight }))),
      bySector: namedWeights(
        Array.from(sectorMap.entries()).map(([sector, weight]) => ({ key: sector, label: sector, weight })),
      ),
      byAssetClass: namedWeights(
        Array.from(assetMap.entries()).map(([label, weight]) => ({ key: label, label, weight })),
      ),
      herfindahl: hhi,
      effectiveHoldings: hhi === 0 ? 0 : 1 / hhi,
      maxWeight: Math.max(0, ...holdings.filter((h) => h.kind !== "cash").map((h) => Math.abs(h.weight))),
    },
    metrics,
    income: {
      trailingDividendIncome,
      portfolioDividendYield: lastEquity === 0 ? 0 : trailingDividendIncome / lastEquity,
      projectedAnnualIncome: trailingDividendIncome + cashIncome,
    },
    curve: buildCurve(aligned.dates, equityCurve, benchCurve, drawdowns),
    correlation: { labels: corrLabels, matrix: corrMatrix },
    riskContribution,
    sensitivities: {
      marketBeta,
      interestRateBeta: durationBeta,
      rateShock100bp,
      equityShockMinus10,
      volShockPlus5,
      dollarBeta: factors.find((row) => row.factor === "US dollar")?.beta ?? null,
      oilBeta: factors.find((row) => row.factor === "Oil")?.beta ?? null,
      goldBeta: factors.find((row) => row.factor === "Gold")?.beta ?? null,
      factors,
      scenarios,
    },
    options: optionRows,
    fundamentals: fundamentalTickers
      .map((ticker) => fundamentalsMap.get(ticker))
      .filter((item): item is Fundamentals => Boolean(item)),
    potentialDrawdown,
    optimization,
    warnings,
  };

  return { ...resultWithoutRating, rating: ratePortfolio(resultWithoutRating) };
}

export async function comparePortfolios(request: CompareRequest): Promise<CompareResult> {
  const analyses = [];
  for (const portfolio of request.portfolios) {
    analyses.push(
      await analyzePortfolio({
        ...portfolio,
        benchmark: request.benchmark ?? portfolio.benchmark,
        lookbackYears: request.lookbackYears ?? portfolio.lookbackYears,
        includeOptimization: false,
        monteCarloPaths: 800,
      }),
    );
  }
  const winnerBySharpe = [...analyses].sort((a, b) => b.metrics.sharpe - a.metrics.sharpe)[0];
  const winnerByRating = [...analyses].sort((a, b) => b.rating.score - a.rating.score)[0];
  return {
    asOf: new Date().toISOString(),
    benchmark: request.benchmark ?? analyses[0]?.portfolio.benchmark ?? "SPY",
    portfolios: analyses.map((analysis) => ({
      name: analysis.portfolio.name,
      rating: analysis.rating,
      metrics: analysis.metrics,
      marketValue: analysis.portfolio.marketValue,
      potentialDrawdown: analysis.potentialDrawdown,
      curve: analysis.curve,
    })),
    winnerBySharpe: winnerBySharpe.portfolio.name,
    winnerByRating: winnerByRating.portfolio.name,
  };
}
