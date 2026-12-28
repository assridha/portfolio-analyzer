import { cacheGet, cacheSet } from "./cache";
import type { DividendEvent, Fundamentals, HistorySeries, PriceBar } from "../types";
import { normalizeTicker } from "../validate";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

interface YahooSession {
  cookie: string;
  crumb: string;
  fetchedAt: number;
}

let session: YahooSession | null = null;

function rawNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value && typeof value === "object" && "raw" in value) {
    const raw = (value as { raw?: unknown }).raw;
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  }
  return null;
}

function rawString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

async function yahooFetch(url: string, cookie?: string): Promise<Response> {
  const headers: Record<string, string> = {
    "User-Agent": UA,
    Accept: "application/json,text/plain,*/*",
  };
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(url, { headers, cache: "no-store" });
  return response;
}

function cookieHeader(response: Response): string {
  const getter = response.headers.getSetCookie?.bind(response.headers);
  const cookies = getter ? getter() : [];
  if (cookies.length > 0) {
    return cookies.map((entry) => entry.split(";")[0]).join("; ");
  }
  const single = response.headers.get("set-cookie");
  return single ? single.split(";")[0] : "";
}

async function getSession(): Promise<YahooSession> {
  if (session && Date.now() - session.fetchedAt < 30 * 60 * 1000) return session;
  const cookieResponse = await yahooFetch("https://fc.yahoo.com");
  const cookie = cookieHeader(cookieResponse);
  const crumbResponse = await yahooFetch("https://query1.finance.yahoo.com/v1/test/getcrumb", cookie);
  const crumb = (await crumbResponse.text()).trim();
  if (!crumb || crumb.includes("<") || crumb.length > 40) {
    throw new Error("Yahoo Finance session could not be established.");
  }
  session = { cookie, crumb, fetchedAt: Date.now() };
  return session;
}

function isoDate(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toISOString().slice(0, 10);
}

export async function fetchHistory(ticker: string, lookbackYears: number): Promise<HistorySeries> {
  const symbol = normalizeTicker(ticker);
  const key = `hist:${symbol}:${lookbackYears}`;
  const cached = cacheGet<HistorySeries>(key);
  if (cached) return cached;
  const range = lookbackYears <= 1 ? "1y" : lookbackYears <= 2 ? "2y" : lookbackYears <= 5 ? "5y" : "10y";
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d&events=div%2Csplit&includeAdjustedClose=true`;
  const response = await yahooFetch(url);
  if (!response.ok) throw new Error(`No market history for ${symbol}.`);
  const payload = (await response.json()) as {
    chart?: {
      result?: Array<{
        meta?: {
          currency?: string;
          symbol?: string;
          longName?: string;
          shortName?: string;
          regularMarketPrice?: number;
          instrumentType?: string;
        };
        timestamp?: number[];
        indicators?: {
          quote?: Array<{ close?: Array<number | null> }>;
          adjclose?: Array<{ adjclose?: Array<number | null> }>;
        };
        events?: { dividends?: Record<string, { amount?: number; date?: number }> };
      }>;
      error?: { description?: string };
    };
  };
  const result = payload.chart?.result?.[0];
  if (!result?.timestamp || !result.indicators?.quote?.[0]?.close) {
    throw new Error(payload.chart?.error?.description || `No market history for ${symbol}.`);
  }
  const closes = result.indicators.quote[0].close ?? [];
  const adj = result.indicators.adjclose?.[0]?.adjclose ?? closes;
  const bars: PriceBar[] = [];
  for (let i = 0; i < result.timestamp.length; i += 1) {
    const close = closes[i];
    const adjClose = adj[i] ?? close;
    if (close == null || adjClose == null || !Number.isFinite(close) || !Number.isFinite(adjClose)) continue;
    bars.push({ date: isoDate(result.timestamp[i]), close, adjClose });
  }
  if (bars.length < 40) throw new Error(`${symbol} does not have enough daily history.`);
  const dividends: DividendEvent[] = Object.values(result.events?.dividends ?? {})
    .filter((event) => typeof event.amount === "number" && typeof event.date === "number")
    .map((event) => ({ date: isoDate(event.date as number), amount: event.amount as number }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const series: HistorySeries = {
    ticker: symbol,
    currency: result.meta?.currency ?? "USD",
    name: result.meta?.longName || result.meta?.shortName || symbol,
    price: result.meta?.regularMarketPrice ?? bars[bars.length - 1].close,
    bars,
    dividends,
    quoteType: result.meta?.instrumentType ?? "EQUITY",
  };
  cacheSet(key, series, 15 * 60 * 1000);
  return series;
}

function qualityFromFundamentals(f: Omit<Fundamentals, "qualityScore" | "qualityNotes" | "applicable">): {
  score: number | null;
  notes: string[];
} {
  if (f.quoteType !== "EQUITY") {
    return { score: null, notes: ["Fund or non-equity listing: company fundamentals are limited."] };
  }
  const notes: string[] = [];
  let score = 50;
  if (f.returnOnEquity != null) {
    if (f.returnOnEquity > 0.15) {
      score += 10;
      notes.push("Return on equity is healthy.");
    } else if (f.returnOnEquity < 0.05) {
      score -= 10;
      notes.push("Return on equity is weak.");
    }
  }
  if (f.profitMargins != null) {
    if (f.profitMargins > 0.12) score += 8;
    else if (f.profitMargins < 0) {
      score -= 12;
      notes.push("The company is currently unprofitable.");
    }
  }
  if (f.revenueGrowth != null) {
    if (f.revenueGrowth > 0.08) score += 6;
    else if (f.revenueGrowth < 0) {
      score -= 6;
      notes.push("Revenue is contracting.");
    }
  }
  if (f.debtToEquity != null) {
    if (f.debtToEquity < 80) score += 6;
    else if (f.debtToEquity > 200) {
      score -= 10;
      notes.push("Leverage is elevated.");
    }
  }
  if (f.currentRatio != null && f.currentRatio < 1) {
    score -= 6;
    notes.push("Current ratio is below 1.");
  }
  if (f.freeCashflow != null && f.freeCashflow > 0) score += 6;
  if (f.trailingPE != null) {
    if (f.trailingPE > 0 && f.trailingPE < 18) score += 6;
    else if (f.trailingPE > 45) {
      score -= 6;
      notes.push("Trailing earnings multiple is rich.");
    } else if (f.trailingPE < 0) {
      score -= 8;
    }
  }
  if (f.payoutRatio != null && f.payoutRatio > 0.9) {
    score -= 4;
    notes.push("Dividend payout is stretched.");
  }
  return { score: Math.max(0, Math.min(100, Math.round(score))), notes };
}

export async function fetchFundamentals(ticker: string): Promise<Fundamentals> {
  const symbol = normalizeTicker(ticker);
  const key = `fund:${symbol}`;
  const cached = cacheGet<Fundamentals>(key);
  if (cached) return cached;
  const auth = await getSession();
  const modules = [
    "price",
    "summaryDetail",
    "defaultKeyStatistics",
    "financialData",
    "assetProfile",
    "fundProfile",
  ].join(",");
  const url = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=${modules}&crumb=${encodeURIComponent(auth.crumb)}`;
  const response = await yahooFetch(url, auth.cookie);
  if (response.status === 401) {
    session = null;
    return fetchFundamentals(symbol);
  }
  if (!response.ok) throw new Error(`Fundamentals unavailable for ${symbol}.`);
  const payload = (await response.json()) as {
    quoteSummary?: { result?: Array<Record<string, Record<string, unknown>>> };
  };
  const result = payload.quoteSummary?.result?.[0];
  if (!result) throw new Error(`Fundamentals unavailable for ${symbol}.`);
  const price = result.price ?? {};
  const summary = result.summaryDetail ?? {};
  const stats = result.defaultKeyStatistics ?? {};
  const financial = result.financialData ?? {};
  const profile = result.assetProfile ?? {};
  const quoteType = rawString(price.quoteType) ?? "EQUITY";
  const base = {
    ticker: symbol,
    name: rawString(price.longName) || rawString(price.shortName) || symbol,
    quoteType,
    sector: rawString(profile.sector),
    industry: rawString(profile.industry),
    country: rawString(profile.country),
    summary: rawString(profile.longBusinessSummary),
    marketCap: rawNumber(summary.marketCap) ?? rawNumber(price.marketCap),
    totalAssets: rawNumber(summary.totalAssets) ?? rawNumber(stats.totalAssets),
    trailingPE: rawNumber(summary.trailingPE),
    forwardPE: rawNumber(summary.forwardPE) ?? rawNumber(stats.forwardPE),
    pegRatio: rawNumber(stats.pegRatio),
    priceToBook: rawNumber(stats.priceToBook),
    priceToSales: rawNumber(summary.priceToSalesTrailing12Months) ?? rawNumber(stats.priceToSalesTrailing12Months),
    enterpriseToEbitda: rawNumber(stats.enterpriseToEbitda),
    profitMargins: rawNumber(financial.profitMargins) ?? rawNumber(stats.profitMargins),
    operatingMargins: rawNumber(financial.operatingMargins),
    grossMargins: rawNumber(financial.grossMargins),
    returnOnEquity: rawNumber(financial.returnOnEquity),
    returnOnAssets: rawNumber(financial.returnOnAssets),
    revenueGrowth: rawNumber(financial.revenueGrowth),
    earningsGrowth: rawNumber(financial.earningsGrowth),
    debtToEquity: rawNumber(financial.debtToEquity),
    currentRatio: rawNumber(financial.currentRatio),
    freeCashflow: rawNumber(financial.freeCashflow),
    dividendYield: rawNumber(summary.dividendYield) ?? rawNumber(summary.yield) ?? rawNumber(stats.yield),
    dividendRate: rawNumber(summary.dividendRate),
    payoutRatio: rawNumber(summary.payoutRatio),
    beta: rawNumber(summary.beta) ?? rawNumber(stats.beta) ?? rawNumber(stats.beta3Year),
    targetMeanPrice: rawNumber(financial.targetMeanPrice),
    recommendationKey: rawString(financial.recommendationKey),
  };
  const quality = qualityFromFundamentals(base);
  const fundamentals: Fundamentals = {
    ...base,
    qualityScore: quality.score,
    qualityNotes: quality.notes,
    applicable: quoteType === "EQUITY",
  };
  cacheSet(key, fundamentals, 30 * 60 * 1000);
  return fundamentals;
}

export interface OptionQuote {
  contractSymbol: string;
  strike: number;
  expiry: string;
  right: "call" | "put";
  lastPrice: number | null;
  bid: number | null;
  ask: number | null;
  impliedVolatility: number | null;
}

export async function fetchOptionChain(underlying: string): Promise<{
  expirations: string[];
  contracts: OptionQuote[];
}> {
  const symbol = normalizeTicker(underlying);
  const key = `opt:${symbol}`;
  const cached = cacheGet<{ expirations: string[]; contracts: OptionQuote[] }>(key);
  if (cached) return cached;
  const auth = await getSession();
  const firstUrl = `https://query2.finance.yahoo.com/v7/finance/options/${encodeURIComponent(symbol)}?crumb=${encodeURIComponent(auth.crumb)}`;
  const first = await yahooFetch(firstUrl, auth.cookie);
  if (!first.ok) throw new Error(`Option chain unavailable for ${symbol}.`);
  const firstPayload = (await first.json()) as {
    optionChain?: {
      result?: Array<{
        expirationDates?: number[];
        options?: Array<{
          expirationDate?: number;
          calls?: Array<Record<string, unknown>>;
          puts?: Array<Record<string, unknown>>;
        }>;
      }>;
    };
  };
  const root = firstPayload.optionChain?.result?.[0];
  const expirations = (root?.expirationDates ?? []).map((epoch) => isoDate(epoch));
  const contracts: OptionQuote[] = [];
  const takeSide = (rows: Array<Record<string, unknown>> | undefined, right: "call" | "put", expiry: string) => {
    for (const row of rows ?? []) {
      contracts.push({
        contractSymbol: String(row.contractSymbol ?? ""),
        strike: Number(row.strike),
        expiry,
        right,
        lastPrice: rawNumber(row.lastPrice),
        bid: rawNumber(row.bid),
        ask: rawNumber(row.ask),
        impliedVolatility: rawNumber(row.impliedVolatility),
      });
    }
  };
  const firstExpiry = root?.options?.[0]?.expirationDate
    ? isoDate(root.options[0].expirationDate)
    : expirations[0];
  if (firstExpiry) {
    takeSide(root?.options?.[0]?.calls, "call", firstExpiry);
    takeSide(root?.options?.[0]?.puts, "put", firstExpiry);
  }
  const packed = { expirations, contracts };
  cacheSet(key, packed, 10 * 60 * 1000);
  return packed;
}

export async function fetchOptionChainForExpiry(
  underlying: string,
  expiry: string,
): Promise<OptionQuote[]> {
  const symbol = normalizeTicker(underlying);
  const key = `opt:${symbol}:${expiry}`;
  const cached = cacheGet<OptionQuote[]>(key);
  if (cached) return cached;
  const auth = await getSession();
  const epoch = Math.floor(new Date(`${expiry}T00:00:00Z`).getTime() / 1000);
  const url = `https://query2.finance.yahoo.com/v7/finance/options/${encodeURIComponent(symbol)}?date=${epoch}&crumb=${encodeURIComponent(auth.crumb)}`;
  const response = await yahooFetch(url, auth.cookie);
  if (!response.ok) return [];
  const payload = (await response.json()) as {
    optionChain?: {
      result?: Array<{
        options?: Array<{
          calls?: Array<Record<string, unknown>>;
          puts?: Array<Record<string, unknown>>;
        }>;
      }>;
    };
  };
  const book = payload.optionChain?.result?.[0]?.options?.[0];
  const contracts: OptionQuote[] = [];
  for (const row of book?.calls ?? []) {
    contracts.push({
      contractSymbol: String(row.contractSymbol ?? ""),
      strike: Number(row.strike),
      expiry,
      right: "call",
      lastPrice: rawNumber(row.lastPrice),
      bid: rawNumber(row.bid),
      ask: rawNumber(row.ask),
      impliedVolatility: rawNumber(row.impliedVolatility),
    });
  }
  for (const row of book?.puts ?? []) {
    contracts.push({
      contractSymbol: String(row.contractSymbol ?? ""),
      strike: Number(row.strike),
      expiry,
      right: "put",
      lastPrice: rawNumber(row.lastPrice),
      bid: rawNumber(row.bid),
      ask: rawNumber(row.ask),
      impliedVolatility: rawNumber(row.impliedVolatility),
    });
  }
  cacheSet(key, contracts, 10 * 60 * 1000);
  return contracts;
}
