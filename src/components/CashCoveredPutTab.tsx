"use client";

import { useMemo, useState } from "react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CashCoveredPutError, evaluateCashCoveredPut } from "@/lib/cashCoveredPut";
import { money, num, pct } from "@/lib/format";

function parseNumber(value: string): number {
  return Number(value);
}

export function CashCoveredPutTab() {
  const [spot, setSpot] = useState("100");
  const [volatility, setVolatility] = useState("25");
  const [stockReturn, setStockReturn] = useState("2");
  const [otmPercent, setOtmPercent] = useState("5");
  const [dteSold, setDteSold] = useState("45");
  const [dteRolled, setDteRolled] = useState("21");
  const [rate, setRate] = useState("4");

  const computed = useMemo(() => {
    try {
      const result = evaluateCashCoveredPut({
        spot: parseNumber(spot),
        volatility: parseNumber(volatility) / 100,
        stockReturn: parseNumber(stockReturn) / 100,
        otmPercent: parseNumber(otmPercent) / 100,
        dteSold: parseNumber(dteSold),
        dteRolled: parseNumber(dteRolled),
        rate: parseNumber(rate) / 100,
        dividendYield: 0,
      });
      return { result, error: null as string | null };
    } catch (err) {
      return {
        result: null,
        error: err instanceof CashCoveredPutError || err instanceof Error ? err.message : "Could not price this put.",
      };
    }
  }, [spot, volatility, stockReturn, otmPercent, dteSold, dteRolled, rate]);

  const chart = computed.result?.sensitivity.map((row) => ({
    stockReturn: Number((row.stockReturn * 100).toFixed(2)),
    cycleRoi: Number((row.cycleRoi * 100).toFixed(2)),
    expiryRoi: Number((row.expiryRoi * 100).toFixed(2)),
  }));

  return (
    <div className="layout">
      <aside className="panel stack">
        <h2>Cash-covered put</h2>
        <p className="muted">
          Sell an out-of-the-money put against cash, then roll it when the remaining DTE hits the roll date.
          ROI uses Black-Scholes marks for the given volatility and stock path.
        </p>
        <label>Spot<input value={spot} onChange={(e) => setSpot(e.target.value)} /></label>
        <div className="row">
          <label>Volatility %<input value={volatility} onChange={(e) => setVolatility(e.target.value)} /></label>
          <label>Stock return % over hold<input value={stockReturn} onChange={(e) => setStockReturn(e.target.value)} /></label>
        </div>
        <div className="row">
          <label>OTM %<input value={otmPercent} onChange={(e) => setOtmPercent(e.target.value)} /></label>
          <label>Rate %<input value={rate} onChange={(e) => setRate(e.target.value)} /></label>
        </div>
        <div className="row">
          <label>DTE when sold<input value={dteSold} onChange={(e) => setDteSold(e.target.value)} /></label>
          <label>DTE when rolled<input value={dteRolled} onChange={(e) => setDteRolled(e.target.value)} /></label>
        </div>
        <p className="small muted">
          Volatility is annualized. Stock return is the move from sale to the roll date.
          At the roll, the put is bought back and a new put is sold at the same OTM % and original DTE.
        </p>
      </aside>
      <section className="panel stack">
        {computed.error ? <p className="error">{computed.error}</p> : null}
        {computed.result ? (
          <>
            <h2>Roll ROI</h2>
            <div className="kpis">
              <div className="kpi"><span>Cycle ROI</span><strong>{pct(computed.result.cycleRoi, 2)}</strong></div>
              <div className="kpi"><span>Annualized ROI</span><strong>{pct(computed.result.annualizedRoi, 2)}</strong></div>
              <div className="kpi"><span>Hold-to-expiry ROI</span><strong>{pct(computed.result.expiryRoi, 2)}</strong></div>
              <div className="kpi"><span>Max profit ROI</span><strong>{pct(computed.result.maxProfitRoi, 2)}</strong></div>
              <div className="kpi"><span>Premium</span><strong>{money(computed.result.premium, 2)}</strong></div>
              <div className="kpi"><span>Close cost</span><strong>{money(computed.result.closeCost, 2)}</strong></div>
              <div className="kpi"><span>Cycle P&amp;L</span><strong>{money(computed.result.cyclePnl, 2)}</strong></div>
              <div className="kpi"><span>Days held</span><strong>{computed.result.daysHeld}</strong></div>
            </div>
            <div className="two">
              <div className="stack">
                <h3>This cycle</h3>
                <p className="muted">Strike {money(computed.result.strike, 2)} · cash reserved {money(computed.result.cashReserved, 2)}</p>
                <p className="muted">Stock at roll {money(computed.result.spotAtRoll, 2)} after {pct(computed.result.periodReturn, 2)} over the hold</p>
                <p className="muted">Put mark at roll {money(computed.result.putValueAtRoll, 2)} with {dteRolled} DTE left</p>
                <p className={computed.result.assignedAtRoll ? "error" : "ok"}>
                  {computed.result.assignedAtRoll ? "Put is in the money at the roll." : "Put is still out of the money at the roll."}
                </p>
              </div>
              <div className="stack">
                <h3>Roll</h3>
                <p className="muted">
                  New strike {money(computed.result.newStrike, 2)} · new premium {money(computed.result.newPremium, 2)}
                </p>
                <p className="muted">Roll credit {money(computed.result.rollCredit, 2)} after buying back the old put</p>
                <p className={computed.result.rolledUp ? "ok" : "muted"}>
                  {computed.result.rolledUp
                    ? "Rolled up: the new strike is higher than the old strike."
                    : "New strike is at or below the old strike."}
                </p>
                <p className="muted">
                  If held to expiry instead: stock {money(computed.result.expirySpot, 2)}, P&amp;L {money(computed.result.expiryPnl, 2)},
                  annualized {pct(computed.result.expiryAnnualizedRoi, 2)}
                  {computed.result.assignedAtExpiry ? ", assigned." : ", expires worthless."}
                </p>
              </div>
            </div>
            {chart ? (
              <>
                <div className="chart">
                  <ResponsiveContainer>
                    <LineChart data={chart} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                      <CartesianGrid stroke="#27485c" strokeDasharray="3 3" />
                      <XAxis
                        dataKey="stockReturn"
                        type="number"
                        domain={[-20, 20]}
                        ticks={[-20, -10, -5, 0, 5, 10, 20]}
                        stroke="#8ea6b6"
                        tickFormatter={(value) => `${value}%`}
                      />
                      <YAxis stroke="#8ea6b6" tickFormatter={(value) => `${value}%`} />
                      <Tooltip
                        formatter={(value) => `${num(Number(value), 2)}%`}
                        labelFormatter={(value) => `Stock return ${num(Number(value), 0)}%`}
                      />
                      <Legend />
                      <Line type="monotone" dataKey="cycleRoi" name="Cycle ROI" stroke="#2ec4b6" dot={false} />
                      <Line type="monotone" dataKey="expiryRoi" name="Expiry ROI" stroke="#e0b15a" strokeDasharray="6 4" dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <p className="small muted">Chart x-axis is stock return over the hold. Annualized ROI stays in the cards above.</p>
              </>
            ) : null}
            <p className="small muted">
              Cycle ROI is premium minus the roll buyback, divided by cash reserved at the strike.
              Annualized ROI compounds that cycle over 365 days. Educational marks only, not investment advice.
            </p>
          </>
        ) : null}
      </section>
    </div>
  );
}
