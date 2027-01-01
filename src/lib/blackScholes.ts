import { normalCdf, normalPdf } from "./math";
import type { OptionGreeks, OptionRight } from "./types";

export interface BlackScholesInput {
  spot: number;
  strike: number;
  timeYears: number;
  rate: number;
  dividendYield: number;
  volatility: number;
  right: OptionRight;
}

function d1d2(input: BlackScholesInput): { d1: number; d2: number; vol: number; t: number } {
  const t = Math.max(input.timeYears, 1 / 365);
  const vol = Math.max(input.volatility, 0.01);
  const sqrtT = Math.sqrt(t);
  const d1 =
    (Math.log(input.spot / input.strike) +
      (input.rate - input.dividendYield + 0.5 * vol * vol) * t) /
    (vol * sqrtT);
  return { d1, d2: d1 - vol * sqrtT, vol, t };
}

export function blackScholesPrice(input: BlackScholesInput): number {
  if (input.spot <= 0 || input.strike <= 0) return 0;
  if (input.timeYears <= 0) {
    return input.right === "call"
      ? Math.max(0, input.spot - input.strike)
      : Math.max(0, input.strike - input.spot);
  }
  const { d1, d2, t } = d1d2(input);
  const dfR = Math.exp(-input.rate * t);
  const dfQ = Math.exp(-input.dividendYield * t);
  if (input.right === "call") {
    return input.spot * dfQ * normalCdf(d1) - input.strike * dfR * normalCdf(d2);
  }
  return input.strike * dfR * normalCdf(-d2) - input.spot * dfQ * normalCdf(-d1);
}

export function blackScholesGreeks(input: BlackScholesInput): OptionGreeks {
  const intrinsic =
    input.right === "call"
      ? Math.max(0, input.spot - input.strike)
      : Math.max(0, input.strike - input.spot);
  const price = blackScholesPrice(input);
  const daysToExpiry = Math.max(0, input.timeYears * 365);
  if (input.timeYears <= 0 || input.spot <= 0 || input.strike <= 0) {
    const delta =
      input.right === "call" ? (input.spot > input.strike ? 1 : 0) : input.spot < input.strike ? -1 : 0;
    return {
      price,
      delta,
      gamma: 0,
      vega: 0,
      theta: 0,
      rho: 0,
      impliedVolatility: input.volatility,
      intrinsic,
      timeValue: Math.max(0, price - intrinsic),
      daysToExpiry,
    };
  }
  const { d1, d2, vol, t } = d1d2(input);
  const dfR = Math.exp(-input.rate * t);
  const dfQ = Math.exp(-input.dividendYield * t);
  const pdf = normalPdf(d1);
  const delta = input.right === "call" ? dfQ * normalCdf(d1) : dfQ * (normalCdf(d1) - 1);
  const gamma = (dfQ * pdf) / (input.spot * vol * Math.sqrt(t));
  const vega = (input.spot * dfQ * pdf * Math.sqrt(t)) / 100;
  const thetaCore = -(input.spot * dfQ * pdf * vol) / (2 * Math.sqrt(t));
  const theta =
    input.right === "call"
      ? (thetaCore -
          input.rate * input.strike * dfR * normalCdf(d2) +
          input.dividendYield * input.spot * dfQ * normalCdf(d1)) /
        365
      : (thetaCore +
          input.rate * input.strike * dfR * normalCdf(-d2) -
          input.dividendYield * input.spot * dfQ * normalCdf(-d1)) /
        365;
  const rho =
    input.right === "call"
      ? (input.strike * t * dfR * normalCdf(d2)) / 100
      : (-input.strike * t * dfR * normalCdf(-d2)) / 100;
  return {
    price,
    delta,
    gamma,
    vega,
    theta,
    rho,
    impliedVolatility: vol,
    intrinsic,
    timeValue: Math.max(0, price - intrinsic),
    daysToExpiry,
  };
}

export function yearsUntil(expiry: string, asOf = new Date()): number {
  const end = new Date(`${expiry}T21:00:00Z`);
  return (end.getTime() - asOf.getTime()) / (365.25 * 24 * 3600 * 1000);
}
