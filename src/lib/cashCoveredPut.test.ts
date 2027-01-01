import { describe, expect, it } from "vitest";
import { CashCoveredPutError, evaluateCashCoveredPut } from "./cashCoveredPut";

const base = {
  spot: 100,
  volatility: 0.25,
  stockReturn: 0.02,
  otmPercent: 0.05,
  dteSold: 45,
  dteRolled: 21,
  rate: 0.04,
  dividendYield: 0,
};

describe("cash-covered put strategy", () => {
  it("collects premium and reports cycle and annualized ROI", () => {
    const result = evaluateCashCoveredPut(base);
    expect(result.strike).toBeCloseTo(95, 8);
    expect(result.premium).toBeGreaterThan(0);
    expect(result.daysHeld).toBe(24);
    expect(result.cashReserved).toBeCloseTo(95, 8);
    expect(result.cycleRoi).toBeCloseTo(result.cyclePnl / result.cashReserved, 10);
    expect(result.maxProfitRoi).toBeCloseTo(result.premium / result.strike, 10);
    expect(result.sensitivity).toHaveLength(9);
  });

  it("rolls up after a rising stock path", () => {
    const result = evaluateCashCoveredPut({ ...base, stockReturn: 0.08 });
    expect(result.spotAtRoll).toBeGreaterThan(base.spot);
    expect(result.rolledUp).toBe(true);
    expect(result.newStrike).toBeGreaterThan(result.strike);
  });

  it("loses money if the stock falls through the strike before the roll", () => {
    const down = evaluateCashCoveredPut({ ...base, stockReturn: -0.1 });
    const up = evaluateCashCoveredPut({ ...base, stockReturn: 0.1 });
    expect(down.assignedAtRoll).toBe(true);
    expect(down.cyclePnl).toBeLessThan(0);
    expect(down.cycleRoi).toBeLessThan(0);
    expect(down.cycleRoi).toBeLessThan(up.cycleRoi);
  });

  it("keeps the full premium when held to expiry above the strike", () => {
    const result = evaluateCashCoveredPut({ ...base, stockReturn: 0.04 });
    expect(result.assignedAtExpiry).toBe(false);
    expect(result.expiryPnl).toBeCloseTo(result.premium, 10);
    expect(result.expiryRoi).toBeCloseTo(result.maxProfitRoi, 10);
  });

  it("rejects a roll DTE that is not earlier than the sale DTE", () => {
    expect(() => evaluateCashCoveredPut({ ...base, dteRolled: 45 })).toThrow(CashCoveredPutError);
  });
});
