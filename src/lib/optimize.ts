import {
  annualizeReturn,
  annualizeVol,
  clamp,
  covarianceMatrix,
  dot,
  invert,
  matVec,
  mean,
  portfolioVol,
  shrinkCovariance,
  stdev,
  sum,
} from "./math";

export interface AssetMoments {
  keys: string[];
  labels: string[];
  dailyReturns: number[][];
  riskFreeRate: number;
}

export interface WeightSolution {
  weights: number[];
  cashWeight: number;
  expectedReturn: number;
  expectedVolatility: number;
  expectedSharpe: number;
}

export function normalizeLongOnly(raw: number[], maxWeight: number): number[] {
  const n = raw.length;
  if (n === 0) return [];
  const cap = Math.max(maxWeight, 1 / n);
  let weights = raw.map((value) => Math.max(0, value));
  for (let iter = 0; iter < 16; iter += 1) {
    weights = weights.map((value) => Math.min(value, cap));
    const total = sum(weights);
    if (total === 0) return Array(n).fill(1 / n);
    weights = weights.map((value) => value / total);
    if (weights.every((value) => value <= cap + 1e-9)) break;
  }
  weights = weights.map((value) => Math.min(value, cap));
  const leftover = 1 - sum(weights);
  if (leftover > 1e-9) {
    const room = weights.map((value) => Math.max(0, cap - value));
    const roomTotal = sum(room);
    if (roomTotal > 0) {
      weights = weights.map((value, i) => value + leftover * (room[i] / roomTotal));
    }
  }
  const total = sum(weights);
  return total === 0 ? Array(n).fill(1 / n) : weights.map((value) => value / total);
}

function solutionFromWeights(
  weights: number[],
  cashWeight: number,
  mu: number[],
  covAnnual: number[][],
  rf: number,
): WeightSolution {
  const expectedReturn = cashWeight * rf + dot(weights, mu);
  const expectedVolatility = portfolioVol(weights, covAnnual);
  const expectedSharpe =
    expectedVolatility === 0 ? 0 : (expectedReturn - rf) / expectedVolatility;
  return { weights, cashWeight, expectedReturn, expectedVolatility, expectedSharpe };
}

export function estimateMoments(input: AssetMoments): {
  mu: number[];
  covAnnual: number[][];
  covDaily: number[][];
} {
  const muRaw = input.dailyReturns.map((series) => annualizeReturn(mean(series)));
  const grand = mean(muRaw);
  const t = input.dailyReturns[0]?.length ?? 0;
  const shrink = t > 0 ? clamp(input.keys.length / (input.keys.length + t / 12), 0.15, 0.65) : 0.4;
  const mu = muRaw.map((value) => (1 - shrink) * value + shrink * grand);
  const covDaily = shrinkCovariance(covarianceMatrix(input.dailyReturns), 0.25);
  const covAnnual = covDaily.map((row) => row.map((value) => value * 252));
  return { mu, covAnnual, covDaily };
}

export function kellyWeights(
  mu: number[],
  covAnnual: number[][],
  rf: number,
  fraction: number,
  maxWeight: number,
  longOnly: boolean,
): WeightSolution {
  const excess = mu.map((value) => value - rf);
  const inv = invert(covAnnual);
  const raw = inv ? matVec(inv, excess) : mu.map((value, i) => excess[i] / Math.max(covAnnual[i][i], 1e-6));
  const scaled = raw.map((value) => value * fraction);
  if (!longOnly) {
    const gross = scaled.reduce((acc, value) => acc + Math.abs(value), 0);
    const cap = 1.5;
    const weights = gross > cap ? scaled.map((value) => (value * cap) / gross) : scaled;
    const invested = sum(weights);
    const cashWeight = 1 - invested;
    return solutionFromWeights(weights, cashWeight, mu, covAnnual, rf);
  }
  const positive = scaled.map((value) => Math.max(0, value));
  const invested = sum(positive);
  if (invested <= 1) {
    const cap = Math.max(maxWeight, 1 / Math.max(positive.length, 1));
    const capped = positive.map((value) => Math.min(value, cap));
    const used = sum(capped);
    return solutionFromWeights(capped, Math.max(0, 1 - used), mu, covAnnual, rf);
  }
  const normalized = normalizeLongOnly(positive, maxWeight);
  return solutionFromWeights(normalized, 0, mu, covAnnual, rf);
}

export function maxSharpeWeights(
  mu: number[],
  covAnnual: number[][],
  rf: number,
  maxWeight: number,
): WeightSolution {
  const excess = mu.map((value) => value - rf);
  const inv = invert(covAnnual);
  const raw = inv ? matVec(inv, excess) : mu.map(() => 1 / mu.length);
  const weights = normalizeLongOnly(raw, maxWeight);
  return solutionFromWeights(weights, 0, mu, covAnnual, rf);
}

export function minVarianceWeights(covAnnual: number[][], mu: number[], rf: number, maxWeight: number): WeightSolution {
  const inv = invert(covAnnual);
  const ones = Array(covAnnual.length).fill(1);
  const raw = inv ? matVec(inv, ones) : ones;
  const weights = normalizeLongOnly(raw, maxWeight);
  return solutionFromWeights(weights, 0, mu, covAnnual, rf);
}

export function riskParityWeights(covAnnual: number[][], mu: number[], rf: number, maxWeight: number): WeightSolution {
  const n = covAnnual.length;
  let weights = Array(n).fill(1 / Math.max(n, 1));
  for (let iter = 0; iter < 80; iter += 1) {
    const sigmaW = matVec(covAnnual, weights);
    const portVar = Math.max(dot(weights, sigmaW), 1e-12);
    const target = portVar / n;
    weights = weights.map((weight, i) => {
      const rc = weight * sigmaW[i];
      const adj = rc === 0 ? weight : weight * Math.sqrt(target / Math.max(rc, 1e-12));
      return adj;
    });
    weights = normalizeLongOnly(weights, maxWeight);
  }
  return solutionFromWeights(weights, 0, mu, covAnnual, rf);
}

export function realizedVol(series: number[]): number {
  return annualizeVol(stdev(series));
}
