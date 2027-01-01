import type { AnalyzeRequest, CompareRequest, PortfolioInput, PositionInput } from "./types";

const TICKER_RE = /^\^?[A-Z0-9][A-Z0-9.\-]{0,14}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeTicker(raw: string): string {
  return raw.trim().toUpperCase().replace(/\./g, "-");
}

export function isValidTicker(raw: string): boolean {
  return TICKER_RE.test(normalizeTicker(raw));
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function parsePosition(raw: unknown, index: number): PositionInput {
  if (!raw || typeof raw !== "object") {
    throw new Error(`Position ${index + 1} is invalid.`);
  }
  const item = raw as Record<string, unknown>;
  const type = item.type === "option" ? "option" : "equity";
  if (type === "equity") {
    const ticker = typeof item.ticker === "string" ? normalizeTicker(item.ticker) : "";
    if (!isValidTicker(ticker)) throw new Error(`Position ${index + 1} needs a valid ticker.`);
    const shares = item.shares === undefined ? undefined : asNumber(item.shares);
    const weight = item.weight === undefined ? undefined : asNumber(item.weight);
    if (shares === undefined && weight === undefined) {
      throw new Error(`Position ${index + 1} needs shares or a weight.`);
    }
    if (shares !== undefined && shares !== null && shares < 0) {
      throw new Error(`Position ${index + 1} shares cannot be negative.`);
    }
    if (weight !== undefined && weight !== null && (weight < 0 || weight > 1.5)) {
      throw new Error(`Position ${index + 1} weight must be between 0 and 1.5.`);
    }
    return {
      type: "equity",
      ticker,
      shares: shares ?? undefined,
      weight: weight ?? undefined,
    };
  }
  const underlying = typeof item.underlying === "string" ? normalizeTicker(item.underlying) : "";
  if (!isValidTicker(underlying)) throw new Error(`Option ${index + 1} needs a valid underlying ticker.`);
  const right = item.right === "put" ? "put" : item.right === "call" ? "call" : null;
  if (!right) throw new Error(`Option ${index + 1} right must be call or put.`);
  const strike = asNumber(item.strike);
  const contracts = asNumber(item.contracts);
  const expiry = typeof item.expiry === "string" ? item.expiry : "";
  if (strike === null || strike <= 0) throw new Error(`Option ${index + 1} needs a positive strike.`);
  if (contracts === null || contracts === 0) throw new Error(`Option ${index + 1} needs a non-zero contract count.`);
  if (!DATE_RE.test(expiry)) throw new Error(`Option ${index + 1} expiry must be YYYY-MM-DD.`);
  const iv = item.impliedVolatility === undefined ? undefined : asNumber(item.impliedVolatility);
  return {
    type: "option",
    underlying,
    right,
    strike,
    expiry,
    contracts: Math.abs(contracts),
    side: item.side === "short" || contracts < 0 ? "short" : "long",
    impliedVolatility: iv && iv > 0 ? iv : undefined,
  };
}

export function parsePortfolio(raw: unknown): PortfolioInput {
  if (!raw || typeof raw !== "object") throw new Error("Portfolio payload is required.");
  const body = raw as Record<string, unknown>;
  if (!Array.isArray(body.positions) || body.positions.length === 0) {
    throw new Error("Add at least one position.");
  }
  if (body.positions.length > 20) throw new Error("A portfolio can include at most 20 positions.");
  const positions = body.positions.map((position, index) => parsePosition(position, index));
  const cash = body.cash === undefined ? 0 : asNumber(body.cash);
  if (cash === null || cash < 0) throw new Error("Cash must be zero or positive.");
  const lookbackYears = body.lookbackYears === undefined ? 5 : asNumber(body.lookbackYears);
  if (lookbackYears === null || lookbackYears < 1 || lookbackYears > 10) {
    throw new Error("Lookback must be between 1 and 10 years.");
  }
  const benchmark =
    typeof body.benchmark === "string" && body.benchmark.trim()
      ? normalizeTicker(body.benchmark)
      : "SPY";
  if (!isValidTicker(benchmark)) throw new Error("Benchmark ticker is invalid.");
  const rf = body.riskFreeRate === undefined || body.riskFreeRate === null ? null : asNumber(body.riskFreeRate);
  if (rf !== null && (rf < 0 || rf > 0.25)) throw new Error("Risk-free rate must be between 0 and 0.25.");
  return {
    name: typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 80) : "Portfolio",
    cash,
    benchmark,
    lookbackYears,
    riskFreeRate: rf,
    positions,
  };
}

export function parseAnalyzeRequest(raw: unknown): AnalyzeRequest {
  const portfolio = parsePortfolio(raw);
  const body = (raw ?? {}) as Record<string, unknown>;
  const paths = body.monteCarloPaths === undefined ? 1200 : asNumber(body.monteCarloPaths);
  if (paths === null || paths < 200 || paths > 4000) {
    throw new Error("monteCarloPaths must be between 200 and 4000.");
  }
  return {
    ...portfolio,
    includeFundamentals: body.includeFundamentals !== false,
    includeOptimization: body.includeOptimization !== false,
    monteCarloPaths: Math.round(paths),
  };
}

export function parseCompareRequest(raw: unknown): CompareRequest {
  if (!raw || typeof raw !== "object") throw new Error("Compare payload is required.");
  const body = raw as Record<string, unknown>;
  if (!Array.isArray(body.portfolios) || body.portfolios.length < 2) {
    throw new Error("Compare at least two portfolios.");
  }
  if (body.portfolios.length > 4) throw new Error("Compare at most four portfolios.");
  return {
    portfolios: body.portfolios.map((portfolio) => parsePortfolio(portfolio)),
    benchmark: typeof body.benchmark === "string" ? normalizeTicker(body.benchmark) : undefined,
    lookbackYears: body.lookbackYears === undefined ? undefined : asNumber(body.lookbackYears) ?? undefined,
  };
}
