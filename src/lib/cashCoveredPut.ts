import { blackScholesPrice } from "./blackScholes";

export interface CashCoveredPutInput {
  spot: number;
  volatility: number;
  stockReturn: number;
  otmPercent: number;
  dteSold: number;
  dteRolled: number;
  rate: number;
  dividendYield: number;
}

export interface CashCoveredPutResult {
  daysHeld: number;
  periodReturn: number;
  strike: number;
  premium: number;
  cashReserved: number;
  spotAtRoll: number;
  putValueAtRoll: number;
  closeCost: number;
  cyclePnl: number;
  cycleRoi: number;
  annualizedRoi: number;
  assignedAtRoll: boolean;
  newStrike: number;
  newPremium: number;
  rollCredit: number;
  rolledUp: boolean;
  expirySpot: number;
  expiryPnl: number;
  expiryRoi: number;
  expiryAnnualizedRoi: number;
  assignedAtExpiry: boolean;
  maxProfitRoi: number;
  sensitivity: Array<{ stockReturn: number; cycleRoi: number; annualizedRoi: number; expiryRoi: number }>;
}

export class CashCoveredPutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CashCoveredPutError";
  }
}

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) {
    throw new CashCoveredPutError(`${name} must be a finite number.`);
  }
}

export function validateCashCoveredPutInput(input: CashCoveredPutInput): void {
  assertFinite("Spot", input.spot);
  assertFinite("Volatility", input.volatility);
  assertFinite("Stock return", input.stockReturn);
  assertFinite("OTM percent", input.otmPercent);
  assertFinite("DTE when sold", input.dteSold);
  assertFinite("DTE when rolled", input.dteRolled);
  assertFinite("Rate", input.rate);
  assertFinite("Dividend yield", input.dividendYield);

  if (input.spot <= 0) throw new CashCoveredPutError("Spot must be greater than 0.");
  if (input.volatility <= 0) throw new CashCoveredPutError("Volatility must be greater than 0.");
  if (input.otmPercent < 0 || input.otmPercent >= 1) {
    throw new CashCoveredPutError("OTM percent must be between 0% and 100%.");
  }
  if (input.dteSold < 1) throw new CashCoveredPutError("DTE when sold must be at least 1 day.");
  if (input.dteRolled < 0) throw new CashCoveredPutError("DTE when rolled cannot be negative.");
  if (input.dteRolled >= input.dteSold) {
    throw new CashCoveredPutError("DTE when rolled must be less than DTE when sold.");
  }
}

function putPrice(
  spot: number,
  strike: number,
  dte: number,
  input: CashCoveredPutInput,
): number {
  return blackScholesPrice({
    spot,
    strike,
    timeYears: dte / 365,
    rate: input.rate,
    dividendYield: input.dividendYield,
    volatility: input.volatility,
    right: "put",
  });
}

function periodReturn(annualReturn: number, days: number): number {
  return (1 + annualReturn) ** (days / 365) - 1;
}

function annualize(roi: number, days: number): number {
  if (days <= 0) return roi;
  if (roi <= -1) return -1;
  return (1 + roi) ** (365 / days) - 1;
}

function expiryOutcome(
  input: CashCoveredPutInput,
  strike: number,
  premium: number,
): { expirySpot: number; expiryPnl: number; expiryRoi: number; assignedAtExpiry: boolean } {
  const expirySpot = input.spot * (1 + periodReturn(input.stockReturn, input.dteSold));
  const assignedAtExpiry = expirySpot < strike;
  const expiryPnl = assignedAtExpiry ? premium - (strike - expirySpot) : premium;
  return {
    expirySpot,
    expiryPnl,
    expiryRoi: expiryPnl / strike,
    assignedAtExpiry,
  };
}

export function evaluateCashCoveredPut(input: CashCoveredPutInput): CashCoveredPutResult {
  validateCashCoveredPutInput(input);

  const daysHeld = input.dteSold - input.dteRolled;
  const holdReturn = periodReturn(input.stockReturn, daysHeld);
  const strike = input.spot * (1 - input.otmPercent);
  const premium = putPrice(input.spot, strike, input.dteSold, input);
  const cashReserved = strike;
  const spotAtRoll = input.spot * (1 + holdReturn);
  const putValueAtRoll = putPrice(spotAtRoll, strike, input.dteRolled, input);
  const closeCost = putValueAtRoll;
  const cyclePnl = premium - closeCost;
  const cycleRoi = cyclePnl / cashReserved;
  const newStrike = spotAtRoll * (1 - input.otmPercent);
  const newPremium = putPrice(spotAtRoll, newStrike, input.dteSold, input);
  const expiry = expiryOutcome(input, strike, premium);

  const sensitivityReturns = [-0.3, -0.2, -0.1, -0.05, 0, 0.05, 0.1, 0.2, 0.3];
  const sensitivity = sensitivityReturns.map((stockReturn) => {
    const scenario = evaluateCashCoveredPutCore({ ...input, stockReturn }, daysHeld, strike, premium, cashReserved);
    return {
      stockReturn,
      cycleRoi: scenario.cycleRoi,
      annualizedRoi: scenario.annualizedRoi,
      expiryRoi: scenario.expiryRoi,
    };
  });

  return {
    daysHeld,
    periodReturn: holdReturn,
    strike,
    premium,
    cashReserved,
    spotAtRoll,
    putValueAtRoll,
    closeCost,
    cyclePnl,
    cycleRoi,
    annualizedRoi: annualize(cycleRoi, daysHeld),
    assignedAtRoll: spotAtRoll < strike,
    newStrike,
    newPremium,
    rollCredit: newPremium - closeCost,
    rolledUp: newStrike > strike,
    expirySpot: expiry.expirySpot,
    expiryPnl: expiry.expiryPnl,
    expiryRoi: expiry.expiryRoi,
    expiryAnnualizedRoi: annualize(expiry.expiryRoi, input.dteSold),
    assignedAtExpiry: expiry.assignedAtExpiry,
    maxProfitRoi: premium / cashReserved,
    sensitivity,
  };
}

function evaluateCashCoveredPutCore(
  input: CashCoveredPutInput,
  daysHeld: number,
  strike: number,
  premium: number,
  cashReserved: number,
): { cycleRoi: number; annualizedRoi: number; expiryRoi: number } {
  const holdReturn = periodReturn(input.stockReturn, daysHeld);
  const spotAtRoll = input.spot * (1 + holdReturn);
  const closeCost = putPrice(spotAtRoll, strike, input.dteRolled, input);
  const cycleRoi = (premium - closeCost) / cashReserved;
  const expiry = expiryOutcome(input, strike, premium);
  return {
    cycleRoi,
    annualizedRoi: annualize(cycleRoi, daysHeld),
    expiryRoi: expiry.expiryRoi,
  };
}
