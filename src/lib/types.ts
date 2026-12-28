export type PositionSide = "long" | "short";
export type OptionRight = "call" | "put";

export interface EquityPositionInput {
  type: "equity";
  ticker: string;
  shares?: number;
  weight?: number;
}

export interface OptionPositionInput {
  type: "option";
  underlying: string;
  right: OptionRight;
  strike: number;
  expiry: string;
  contracts: number;
  side?: PositionSide;
  impliedVolatility?: number;
}

export type PositionInput = EquityPositionInput | OptionPositionInput;

export interface PortfolioInput {
  name?: string;
  cash?: number;
  benchmark?: string;
  lookbackYears?: number;
  riskFreeRate?: number | null;
  positions: PositionInput[];
}

export interface AnalyzeRequest extends PortfolioInput {
  includeFundamentals?: boolean;
  includeOptimization?: boolean;
  monteCarloPaths?: number;
}

export interface CompareRequest {
  portfolios: PortfolioInput[];
  benchmark?: string;
  lookbackYears?: number;
}

export interface PriceBar {
  date: string;
  close: number;
  adjClose: number;
}

export interface DividendEvent {
  date: string;
  amount: number;
}

export interface HistorySeries {
  ticker: string;
  currency: string;
  name: string;
  price: number;
  bars: PriceBar[];
  dividends: DividendEvent[];
  quoteType: string;
}

export interface Fundamentals {
  ticker: string;
  name: string;
  quoteType: string;
  sector: string | null;
  industry: string | null;
  country: string | null;
  summary: string | null;
  marketCap: number | null;
  totalAssets: number | null;
  trailingPE: number | null;
  forwardPE: number | null;
  pegRatio: number | null;
  priceToBook: number | null;
  priceToSales: number | null;
  enterpriseToEbitda: number | null;
  profitMargins: number | null;
  operatingMargins: number | null;
  grossMargins: number | null;
  returnOnEquity: number | null;
  returnOnAssets: number | null;
  revenueGrowth: number | null;
  earningsGrowth: number | null;
  debtToEquity: number | null;
  currentRatio: number | null;
  freeCashflow: number | null;
  dividendYield: number | null;
  dividendRate: number | null;
  payoutRatio: number | null;
  beta: number | null;
  targetMeanPrice: number | null;
  recommendationKey: string | null;
  qualityScore: number | null;
  qualityNotes: string[];
  applicable: boolean;
}

export interface OptionGreeks {
  price: number;
  delta: number;
  gamma: number;
  vega: number;
  theta: number;
  rho: number;
  impliedVolatility: number;
  intrinsic: number;
  timeValue: number;
  daysToExpiry: number;
}

export interface HoldingSnapshot {
  id: string;
  kind: "equity" | "option" | "cash";
  label: string;
  ticker: string;
  quantity: number;
  price: number;
  marketValue: number;
  weight: number;
  deltaExposure: number;
  sector: string | null;
  dividendYield: number | null;
  annualIncome: number;
  marketCap: number | null;
  totalAssets: number | null;
}

export interface MetricSet {
  totalReturn: number;
  cagr: number;
  priceReturn: number;
  dividendContribution: number;
  volatility: number;
  downsideDeviation: number;
  sharpe: number;
  sortino: number;
  calmar: number;
  omega: number;
  treynor: number | null;
  informationRatio: number | null;
  alpha: number | null;
  beta: number | null;
  rSquared: number | null;
  trackingError: number | null;
  maxDrawdown: number;
  maxDrawdownStart: string | null;
  maxDrawdownTrough: string | null;
  maxDrawdownRecovery: string | null;
  ulcerIndex: number;
  var95: number;
  var99: number;
  cvar95: number;
  cvar99: number;
  skewness: number;
  excessKurtosis: number;
  winRate: number;
  bestDay: number;
  worstDay: number;
  upsideCapture: number | null;
  downsideCapture: number | null;
}

export interface DrawdownPoint {
  date: string;
  equity: number;
  drawdown: number;
  benchmark: number;
}

export interface NamedWeight {
  key: string;
  label: string;
  weight: number;
}

export interface FactorExposure {
  factor: string;
  proxy: string;
  beta: number;
  tStat: number;
  contribution: string;
}

export interface SensitivitySet {
  marketBeta: number | null;
  interestRateBeta: number | null;
  rateShock100bp: number | null;
  equityShockMinus10: number | null;
  volShockPlus5: number | null;
  dollarBeta: number | null;
  oilBeta: number | null;
  goldBeta: number | null;
  factors: FactorExposure[];
  scenarios: Array<{
    name: string;
    description: string;
    estimatedReturn: number;
  }>;
}

export interface OptimizationPlan {
  method: string;
  fraction: number;
  notes: string[];
  targetWeights: NamedWeight[];
  cashWeight: number;
  expectedReturn: number;
  expectedVolatility: number;
  expectedSharpe: number;
  trades: Array<{
    ticker: string;
    currentWeight: number;
    targetWeight: number;
    deltaWeight: number;
    action: "buy" | "sell" | "hold";
  }>;
  alternatives: Array<{
    method: string;
    expectedReturn: number;
    expectedVolatility: number;
    expectedSharpe: number;
    weights: NamedWeight[];
  }>;
}

export interface RatingBreakdown {
  score: number;
  grade: string;
  label: string;
  summary: string;
  pillars: Array<{
    name: string;
    score: number;
    weight: number;
    note: string;
  }>;
  strengths: string[];
  risks: string[];
}

export interface PotentialDrawdown {
  historicalMaxDrawdown: number;
  monteCarloMedian: number;
  monteCarloP95: number;
  monteCarloP99: number;
  horizonDays: number;
  paths: number;
  interpretation: string;
}

export interface AnalyzeResult {
  asOf: string;
  dataSource: string;
  delayedQuotes: boolean;
  disclaimer: string;
  portfolio: {
    name: string;
    marketValue: number;
    cash: number;
    benchmark: string;
    lookbackYears: number;
    startDate: string;
    endDate: string;
    observations: number;
    riskFreeRate: number;
    riskFreeSource: string;
  };
  holdings: HoldingSnapshot[];
  allocation: {
    byHolding: NamedWeight[];
    bySector: NamedWeight[];
    byAssetClass: NamedWeight[];
    herfindahl: number;
    effectiveHoldings: number;
    maxWeight: number;
  };
  metrics: MetricSet;
  income: {
    trailingDividendIncome: number;
    portfolioDividendYield: number;
    projectedAnnualIncome: number;
  };
  curve: DrawdownPoint[];
  correlation: {
    labels: string[];
    matrix: number[][];
  };
  riskContribution: NamedWeight[];
  sensitivities: SensitivitySet;
  options: Array<{
    label: string;
    underlying: string;
    right: OptionRight;
    strike: number;
    expiry: string;
    contracts: number;
    side: PositionSide;
    mark: number;
    marketValue: number;
    greeks: OptionGreeks;
    pricingSource: string;
  }>;
  fundamentals: Fundamentals[];
  potentialDrawdown: PotentialDrawdown;
  optimization: OptimizationPlan | null;
  rating: RatingBreakdown;
  warnings: string[];
}

export interface CompareResult {
  asOf: string;
  benchmark: string;
  portfolios: Array<{
    name: string;
    rating: RatingBreakdown;
    metrics: MetricSet;
    marketValue: number;
    potentialDrawdown: PotentialDrawdown;
    curve: DrawdownPoint[];
  }>;
  winnerBySharpe: string;
  winnerByRating: string;
}
