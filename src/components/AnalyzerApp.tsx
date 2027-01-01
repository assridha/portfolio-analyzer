"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { compact, money, num, pct } from "@/lib/format";
import { SAMPLE_PORTFOLIOS } from "@/lib/samples";
import type { AnalyzeResult, CompareResult, PortfolioInput, PositionInput } from "@/lib/types";
import { CashCoveredPutTab } from "./CashCoveredPutTab";

type View = "analyze" | "compare" | "put" | "api";
type Tab = "overview" | "risk" | "factors" | "holdings" | "fundamentals" | "optimize" | "stress";

interface DraftEquity {
  id: string;
  type: "equity";
  ticker: string;
  shares: string;
}

interface DraftOption {
  id: string;
  type: "option";
  underlying: string;
  right: "call" | "put";
  strike: string;
  expiry: string;
  contracts: string;
  side: "long" | "short";
}

type DraftPosition = DraftEquity | DraftOption;

interface DraftPortfolio {
  name: string;
  cash: string;
  benchmark: string;
  lookbackYears: string;
  positions: DraftPosition[];
}

const STORAGE_KEY = "portfolio-desk-saved";

function uid(): string {
  return Math.random().toString(36).slice(2, 9);
}

function emptyEquity(): DraftEquity {
  return { id: uid(), type: "equity", ticker: "", shares: "10" };
}

function emptyOption(): DraftOption {
  return {
    id: uid(),
    type: "option",
    underlying: "AAPL",
    right: "call",
    strike: "300",
    expiry: "2027-03-19",
    contracts: "1",
    side: "long",
  };
}

function fromSample(sample: PortfolioInput): DraftPortfolio {
  return {
    name: sample.name ?? "Portfolio",
    cash: String(sample.cash ?? 0),
    benchmark: sample.benchmark ?? "SPY",
    lookbackYears: String(sample.lookbackYears ?? 5),
    positions: sample.positions.map((position) =>
      position.type === "equity"
        ? { id: uid(), type: "equity", ticker: position.ticker, shares: String(position.shares ?? 10) }
        : {
            id: uid(),
            type: "option",
            underlying: position.underlying,
            right: position.right,
            strike: String(position.strike),
            expiry: position.expiry,
            contracts: String(position.contracts),
            side: position.side ?? "long",
          },
    ),
  };
}

function toInput(draft: DraftPortfolio): PortfolioInput {
  const positions: PositionInput[] = draft.positions
    .filter((position) => (position.type === "equity" ? position.ticker.trim() : position.underlying.trim()))
    .map((position) =>
      position.type === "equity"
        ? { type: "equity", ticker: position.ticker, shares: Number(position.shares) }
        : {
            type: "option",
            underlying: position.underlying,
            right: position.right,
            strike: Number(position.strike),
            expiry: position.expiry,
            contracts: Number(position.contracts),
            side: position.side,
          },
    );
  return {
    name: draft.name,
    cash: Number(draft.cash) || 0,
    benchmark: draft.benchmark || "SPY",
    lookbackYears: Number(draft.lookbackYears) || 5,
    positions,
  };
}

function loadSaved(): DraftPortfolio[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as DraftPortfolio[]) : [];
  } catch {
    return [];
  }
}

function heatColor(value: number): string {
  const t = (value + 1) / 2;
  const r = Math.round(239 * (1 - t) + 46 * t);
  const g = Math.round(107 * (1 - t) + 196 * t);
  const b = Math.round(107 * (1 - t) + 182 * t);
  return `rgba(${r}, ${g}, ${b}, 0.85)`;
}

export function AnalyzerApp() {
  const [view, setView] = useState<View>("analyze");
  const [tab, setTab] = useState<Tab>("overview");
  const [draft, setDraft] = useState<DraftPortfolio>(fromSample(SAMPLE_PORTFOLIOS[0]));
  const [saved, setSaved] = useState<DraftPortfolio[]>([]);
  const [result, setResult] = useState<AnalyzeResult | null>(null);
  const [compare, setCompare] = useState<CompareResult | null>(null);
  const [selectedCompare, setSelectedCompare] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    async function hydrate() {
      try {
        const response = await fetch("/api/v1/portfolios");
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load saved portfolios.");
        let portfolios = (data.portfolios as PortfolioInput[]).map(fromSample);
        const local = loadSaved();
        if (portfolios.length === 0 && local.length > 0) {
          for (const item of local) {
            await fetch("/api/v1/portfolios", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(toInput(item)),
            });
          }
          portfolios = local;
        }
        if (!cancelled) setSaved(portfolios);
      } catch {
        if (!cancelled) setSaved(loadSaved());
      }
    }
    void hydrate();
    return () => {
      cancelled = true;
    };
  }, []);

  const payload = useMemo(() => toInput(draft), [draft]);

  function persistLocal(next: DraftPortfolio[]) {
    setSaved(next);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }

  async function refreshSaved() {
    const response = await fetch("/api/v1/portfolios");
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not load saved portfolios.");
    persistLocal((data.portfolios as PortfolioInput[]).map(fromSample));
  }

  async function saveCurrent() {
    setError(null);
    try {
      const response = await fetch("/api/v1/portfolios", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save portfolio.");
      await refreshSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save portfolio.");
    }
  }

  async function deleteSaved(name: string) {
    setError(null);
    try {
      const response = await fetch(`/api/v1/portfolios?name=${encodeURIComponent(name)}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not delete portfolio.");
      persistLocal(saved.filter((item) => item.name !== name));
      setSelectedCompare((current) => current.filter((item) => item !== name));
      setCompare((current) =>
        current && current.portfolios.some((portfolio) => portfolio.name === name) ? null : current,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete portfolio.");
    }
  }

  async function runAnalyze() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/v1/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Analysis failed.");
      setResult(data as AnalyzeResult);
      setTab("overview");
      window.requestAnimationFrame(() => {
        document.getElementById("results-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Analysis failed.");
    } finally {
      setBusy(false);
    }
  }

  async function runCompare() {
    const chosen = saved.filter((item) => selectedCompare.includes(item.name));
    const portfolios = (chosen.length >= 2 ? chosen : [draft, ...saved]).slice(0, 4).map(toInput);
    if (portfolios.length < 2) {
      setError("Save at least two portfolios, or keep the current draft plus one saved mix.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/v1/compare", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ portfolios }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Comparison failed.");
      setCompare(data as CompareResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Comparison failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="app-shell">
      <div className="topbar">
        <div className="brand">
          <h1>Portfolio Desk</h1>
          <p>Build a mix of stocks, funds, cash, and options. Score risk-return quality, compare alternatives, and rebalance with half-Kelly.</p>
        </div>
        <div className="nav">
          <button className={view === "analyze" ? "active" : ""} onClick={() => setView("analyze")}>Analyze</button>
          <button className={view === "compare" ? "active" : ""} onClick={() => setView("compare")}>Compare</button>
          <button className={view === "put" ? "active" : ""} onClick={() => setView("put")}>Cash-covered put</button>
          <button className={view === "api" ? "active" : ""} onClick={() => setView("api")}>Grok Bot API</button>
        </div>
      </div>
      <div className="disclaimer">
        Educational analytics on delayed public market data. Dividends are included in total return. Option history is marked with Black-Scholes. Not investment advice.
      </div>
      {error ? <p className="error">{error}</p> : null}

      {view === "api" ? (
        <section className="panel stack">
          <h2>Grok Bot integration</h2>
          <p className="muted">A bot can POST the same portfolio JSON the desk uses and read ratings, drawdowns, sensitivities, fundamentals, and Kelly trades.</p>
          <pre>{`POST /api/v1/analyze
POST /api/v1/compare
POST /api/v1/optimize
POST /api/v1/portfolios
GET  /api/v1/portfolios
GET  /api/v1/portfolios?name=Core
DELETE /api/v1/portfolios?name=Core
GET  /api/v1/quote?ticker=MSFT
GET  /api/v1/fundamentals?ticker=MSFT
GET  /api/v1/options?ticker=MSFT
GET  /api/v1/openapi`}</pre>
          <p className="muted">POST /api/v1/portfolios saves a named composition for the signed-in owner. The analyzer loads that same list. A Grok Bot call has to reach the app as that owner, or with the owner&apos;s personal API key.</p>
          <Link href="/api-docs">Open the full API notes</Link>
        </section>
      ) : null}

      {view === "put" ? <CashCoveredPutTab /> : null}

      {view === "compare" ? (
        <section className="panel stack">
          <h2>Compare compositions</h2>
          <p className="muted">Select saved portfolios. If fewer than two are selected, the current draft is included.</p>
          <div className="stack">
            {saved.length === 0 ? <p className="muted">Save portfolios from the Analyze view first.</p> : null}
            {saved.map((item) => (
              <div key={item.name} className="saved-row">
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={selectedCompare.includes(item.name)}
                    onChange={(event) => {
                      setSelectedCompare((current) =>
                        event.target.checked ? [...current, item.name] : current.filter((name) => name !== item.name),
                      );
                    }}
                  />
                  <span>{item.name}</span>
                </label>
                <button className="danger" onClick={() => void deleteSaved(item.name)}>Delete</button>
              </div>
            ))}
          </div>
          <button className="primary" onClick={runCompare} disabled={busy}>{busy ? "Comparing…" : "Compare portfolios"}</button>
          {compare ? <ComparePanel compare={compare} /> : null}
        </section>
      ) : null}

      {view === "analyze" ? (
        <div className="layout">
          <aside className="panel stack">
            <h2>Portfolio</h2>
            <label>Name<input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
            <div className="row">
              <label>Cash<input value={draft.cash} onChange={(e) => setDraft({ ...draft, cash: e.target.value })} /></label>
              <label>Benchmark<input value={draft.benchmark} onChange={(e) => setDraft({ ...draft, benchmark: e.target.value })} /></label>
            </div>
            <label>Lookback years
              <select value={draft.lookbackYears} onChange={(e) => setDraft({ ...draft, lookbackYears: e.target.value })}>
                <option value="1">1</option>
                <option value="3">3</option>
                <option value="5">5</option>
                <option value="10">10</option>
              </select>
            </label>
            <div className="sample-row">
              {SAMPLE_PORTFOLIOS.map((sample) => (
                <button key={sample.name} className="ghost" onClick={() => setDraft(fromSample(sample))}>{sample.name}</button>
              ))}
            </div>
            {draft.positions.map((position, index) => (
              <div className="position stack" key={position.id}>
                {position.type === "equity" ? (
                  <div className="row">
                    <label>Ticker<input value={position.ticker} onChange={(e) => {
                      const positions = [...draft.positions];
                      positions[index] = { ...position, ticker: e.target.value.toUpperCase() };
                      setDraft({ ...draft, positions });
                    }} /></label>
                    <label>Shares<input value={position.shares} onChange={(e) => {
                      const positions = [...draft.positions];
                      positions[index] = { ...position, shares: e.target.value };
                      setDraft({ ...draft, positions });
                    }} /></label>
                  </div>
                ) : (
                  <>
                    <div className="row">
                      <label>Underlying<input value={position.underlying} onChange={(e) => {
                        const positions = [...draft.positions];
                        positions[index] = { ...position, underlying: e.target.value.toUpperCase() };
                        setDraft({ ...draft, positions });
                      }} /></label>
                      <label>Right
                        <select value={position.right} onChange={(e) => {
                          const positions = [...draft.positions];
                          positions[index] = { ...position, right: e.target.value as "call" | "put" };
                          setDraft({ ...draft, positions });
                        }}>
                          <option value="call">Call</option>
                          <option value="put">Put</option>
                        </select>
                      </label>
                    </div>
                    <div className="row">
                      <label>Strike<input value={position.strike} onChange={(e) => {
                        const positions = [...draft.positions];
                        positions[index] = { ...position, strike: e.target.value };
                        setDraft({ ...draft, positions });
                      }} /></label>
                      <label>Expiry<input type="date" value={position.expiry} onChange={(e) => {
                        const positions = [...draft.positions];
                        positions[index] = { ...position, expiry: e.target.value };
                        setDraft({ ...draft, positions });
                      }} /></label>
                    </div>
                    <div className="row">
                      <label>Contracts<input value={position.contracts} onChange={(e) => {
                        const positions = [...draft.positions];
                        positions[index] = { ...position, contracts: e.target.value };
                        setDraft({ ...draft, positions });
                      }} /></label>
                      <label>Side
                        <select value={position.side} onChange={(e) => {
                          const positions = [...draft.positions];
                          positions[index] = { ...position, side: e.target.value as "long" | "short" };
                          setDraft({ ...draft, positions });
                        }}>
                          <option value="long">Long</option>
                          <option value="short">Short</option>
                        </select>
                      </label>
                    </div>
                  </>
                )}
                <button className="danger" onClick={() => setDraft({ ...draft, positions: draft.positions.filter((item) => item.id !== position.id) })}>Remove</button>
              </div>
            ))}
            <div className="row">
              <button className="ghost" onClick={() => setDraft({ ...draft, positions: [...draft.positions, emptyEquity()] })}>Add stock</button>
              <button className="ghost" onClick={() => setDraft({ ...draft, positions: [...draft.positions, emptyOption()] })}>Add option</button>
            </div>
            <button className="primary" onClick={runAnalyze} disabled={busy}>{busy ? "Analyzing…" : "Analyze portfolio"}</button>
            <button className="ghost" onClick={() => void saveCurrent()}>Save composition</button>
            {saved.length > 0 ? (
              <div className="stack">
                <h3>Saved</h3>
                {saved.map((item) => (
                  <div key={item.name} className="saved-row">
                    <button className="ghost" onClick={() => setDraft(item)}>{item.name}</button>
                    <button className="danger" onClick={() => void deleteSaved(item.name)}>Delete</button>
                  </div>
                ))}
              </div>
            ) : null}
          </aside>
          <section className="panel" id="results-panel">
            {!result ? (
              <div className="stack">
                <h2>Ready when you are</h2>
                <p className="muted">Load a sample or enter tickers, then analyze. The desk pulls public prices, dividends, fundamentals, and option chains, then scores the mix.</p>
              </div>
            ) : (
              <Results result={result} tab={tab} setTab={setTab} />
            )}
          </section>
        </div>
      ) : null}
    </main>
  );
}

function Results({ result, tab, setTab }: { result: AnalyzeResult; tab: Tab; setTab: (tab: Tab) => void }) {
  const curve = result.curve.filter((_, index) => index % 3 === 0 || index === result.curve.length - 1);
  return (
    <div className="stack">
      <div className="rating-card">
        <div className="grade" style={{ ["--score" as string]: `${result.rating.score}%` }}>
          <span>{result.rating.grade}</span>
        </div>
        <div>
          <h2>{result.portfolio.name} · {result.rating.score}/100 · {result.rating.label}</h2>
          <p className="muted">{result.rating.summary}</p>
          <p className="small muted">{result.portfolio.startDate} to {result.portfolio.endDate} · {result.portfolio.observations} sessions · rf {pct(result.portfolio.riskFreeRate, 2)} from {result.portfolio.riskFreeSource}</p>
        </div>
      </div>
      <div className="kpis">
        <div className="kpi"><span>Market value</span><strong>{money(result.portfolio.marketValue)}</strong></div>
        <div className="kpi"><span>CAGR</span><strong>{pct(result.metrics.cagr)}</strong></div>
        <div className="kpi"><span>Sharpe</span><strong>{num(result.metrics.sharpe)}</strong></div>
        <div className="kpi"><span>Max drawdown</span><strong>{pct(result.metrics.maxDrawdown)}</strong></div>
        <div className="kpi"><span>Volatility</span><strong>{pct(result.metrics.volatility)}</strong></div>
        <div className="kpi"><span>Sortino</span><strong>{num(result.metrics.sortino)}</strong></div>
        <div className="kpi"><span>95% potential DD</span><strong>{pct(result.potentialDrawdown.monteCarloP95)}</strong></div>
        <div className="kpi"><span>Dividend yield</span><strong>{pct(result.income.portfolioDividendYield, 2)}</strong></div>
      </div>
      <div className="tabs">
        {(["overview", "risk", "factors", "holdings", "fundamentals", "optimize", "stress"] as Tab[]).map((item) => (
          <button key={item} className={tab === item ? "primary" : "ghost"} onClick={() => setTab(item)}>{item}</button>
        ))}
      </div>

      {tab === "overview" ? (
        <>
          <div className="chart">
            <ResponsiveContainer>
              <LineChart data={curve}>
                <CartesianGrid stroke="#27485c" strokeDasharray="3 3" />
                <XAxis dataKey="date" hide />
                <YAxis stroke="#8ea6b6" domain={["auto", "auto"]} />
                <Tooltip />
                <Legend />
                <Line type="monotone" dataKey="equity" name="Portfolio" stroke="#2ec4b6" dot={false} />
                <Line type="monotone" dataKey="benchmark" name={result.portfolio.benchmark} stroke="#e0b15a" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="two">
            <div>
              <h3>Strengths</h3>
              <ul className="list">{result.rating.strengths.map((item) => <li key={item}>{item}</li>)}</ul>
            </div>
            <div>
              <h3>Risks</h3>
              <ul className="list">{result.rating.risks.map((item) => <li key={item}>{item}</li>)}</ul>
            </div>
          </div>
          <div className="pillars">
            {result.rating.pillars.map((pillar) => (
              <div key={pillar.name}>
                <div className="row"><strong>{pillar.name}</strong><span>{pillar.score}</span></div>
                <div className="bar"><i style={{ width: `${pillar.score}%` }} /></div>
                <div className="small muted">{pillar.note}</div>
              </div>
            ))}
          </div>
        </>
      ) : null}

      {tab === "risk" ? (
        <>
          <div className="chart">
            <ResponsiveContainer>
              <AreaChart data={curve}>
                <CartesianGrid stroke="#27485c" strokeDasharray="3 3" />
                <XAxis dataKey="date" hide />
                <YAxis stroke="#8ea6b6" tickFormatter={(value) => `${Math.round(Number(value) * 100)}%`} />
                <Tooltip formatter={(value) => pct(Number(value))} />
                <Area type="monotone" dataKey="drawdown" name="Drawdown" stroke="#ef6b6b" fill="#ef6b6b55" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="table-wrap">
            <table>
              <tbody>
                <tr><th>Total return</th><td>{pct(result.metrics.totalReturn)}</td><th>Price return</th><td>{pct(result.metrics.priceReturn)}</td></tr>
                <tr><th>Dividend contribution</th><td>{pct(result.metrics.dividendContribution)}</td><th>Calmar</th><td>{num(result.metrics.calmar)}</td></tr>
                <tr><th>VaR 95%</th><td>{pct(result.metrics.var95, 2)}</td><th>CVaR 95%</th><td>{pct(result.metrics.cvar95, 2)}</td></tr>
                <tr><th>Ulcer index</th><td>{pct(result.metrics.ulcerIndex, 2)}</td><th>Omega</th><td>{num(result.metrics.omega)}</td></tr>
                <tr><th>Beta</th><td>{num(result.metrics.beta)}</td><th>Alpha</th><td>{pct(result.metrics.alpha)}</td></tr>
                <tr><th>Upside capture</th><td>{num(result.metrics.upsideCapture)}</td><th>Downside capture</th><td>{num(result.metrics.downsideCapture)}</td></tr>
                <tr><th>Historical MDD window</th><td colSpan={3}>{result.metrics.maxDrawdownStart} → {result.metrics.maxDrawdownTrough} {result.metrics.maxDrawdownRecovery ? `recovered ${result.metrics.maxDrawdownRecovery}` : "not yet recovered"}</td></tr>
                <tr><th>Potential DD median / 95 / 99</th><td colSpan={3}>{pct(result.potentialDrawdown.monteCarloMedian)} / {pct(result.potentialDrawdown.monteCarloP95)} / {pct(result.potentialDrawdown.monteCarloP99)}</td></tr>
              </tbody>
            </table>
          </div>
          <p className="muted">{result.potentialDrawdown.interpretation}</p>
          <h3>Risk contribution</h3>
          <div className="chart">
            <ResponsiveContainer>
              <BarChart data={result.riskContribution}>
                <CartesianGrid stroke="#27485c" strokeDasharray="3 3" />
                <XAxis dataKey="label" stroke="#8ea6b6" />
                <YAxis stroke="#8ea6b6" tickFormatter={(value) => `${Math.round(value * 100)}%`} />
                <Tooltip />
                <Bar dataKey="weight" fill="#2ec4b6" />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <h3>Correlation</h3>
          <div className="heat">
            <div className="heat-row">
              <div />
              {result.correlation.labels.map((label) => <div key={label} className="small muted">{label}</div>)}
            </div>
            {result.correlation.matrix.map((row, i) => (
              <div className="heat-row" key={result.correlation.labels[i]}>
                <div className="small muted">{result.correlation.labels[i]}</div>
                {row.map((value, j) => (
                  <div key={`${i}-${j}`} className="heat-cell" style={{ background: heatColor(value) }}>{value.toFixed(2)}</div>
                ))}
              </div>
            ))}
          </div>
        </>
      ) : null}

      {tab === "factors" ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Factor</th><th>Proxy</th><th>Beta</th><th>t-stat</th><th>Reading</th></tr></thead>
            <tbody>
              {result.sensitivities.factors.map((factor) => (
                <tr key={factor.factor}>
                  <td>{factor.factor}</td>
                  <td>{factor.proxy}</td>
                  <td>{num(factor.beta)}</td>
                  <td>{num(factor.tStat)}</td>
                  <td>{factor.contribution}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">Interest-rate beta is the TLT duration exposure. A +100 bp shock is mapped as {pct(result.sensitivities.rateShock100bp)}.</p>
        </div>
      ) : null}

      {tab === "holdings" ? (
        <>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Holding</th><th>Qty</th><th>Price</th><th>Value</th><th>Market cap</th><th>Weight</th><th>Delta $</th><th>Income</th></tr></thead>
              <tbody>
                {result.holdings.map((holding) => (
                  <tr key={holding.id}>
                    <td>{holding.label}<div className="small muted">{holding.sector}</div></td>
                    <td>{num(holding.quantity, holding.kind === "equity" ? 2 : 0)}</td>
                    <td>{money(holding.price, 2)}</td>
                    <td>{money(holding.marketValue)}</td>
                    <td>{holding.marketCap != null ? compact(holding.marketCap) : holding.totalAssets != null ? `${compact(holding.totalAssets)} assets` : "—"}</td>
                    <td>{pct(holding.weight)}</td>
                    <td>{money(holding.deltaExposure)}</td>
                    <td>{money(holding.annualIncome)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.options.length > 0 ? (
            <div className="table-wrap">
              <h3>Option Greeks</h3>
              <table>
                <thead><tr><th>Contract</th><th>Mark</th><th>Delta</th><th>Gamma</th><th>Vega</th><th>Theta</th><th>Rho</th><th>IV</th></tr></thead>
                <tbody>
                  {result.options.map((option) => (
                    <tr key={option.label}>
                      <td>{option.label}<div className="small muted">{option.pricingSource}</div></td>
                      <td>{money(option.mark, 2)}</td>
                      <td>{num(option.greeks.delta, 3)}</td>
                      <td>{num(option.greeks.gamma, 4)}</td>
                      <td>{num(option.greeks.vega, 3)}</td>
                      <td>{num(option.greeks.theta, 3)}</td>
                      <td>{num(option.greeks.rho, 3)}</td>
                      <td>{pct(option.greeks.impliedVolatility)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          <p className="muted">Effective holdings {num(result.allocation.effectiveHoldings, 1)} · largest weight {pct(result.allocation.maxWeight)} · trailing income {money(result.income.trailingDividendIncome)}</p>
        </>
      ) : null}

      {tab === "fundamentals" ? (
        <div className="stack">
          {result.fundamentals.map((item) => (
            <div key={item.ticker} className="position">
              <h3>{item.ticker} · {item.name}</h3>
              <p className="muted">{item.applicable ? `${item.sector ?? "—"} · ${item.industry ?? "—"} · quality ${item.qualityScore ?? "n/a"}` : `${item.quoteType} · fund profile`}</p>
              {item.applicable ? (
                <>
                  <div className="kpis">
                    <div className="kpi"><span>Market cap</span><strong>{compact(item.marketCap)}</strong></div>
                    <div className="kpi"><span>P/E</span><strong>{num(item.trailingPE, 1)}</strong></div>
                    <div className="kpi"><span>Fwd P/E</span><strong>{num(item.forwardPE, 1)}</strong></div>
                    <div className="kpi"><span>ROE</span><strong>{pct(item.returnOnEquity)}</strong></div>
                    <div className="kpi"><span>FCF</span><strong>{compact(item.freeCashflow)}</strong></div>
                  </div>
                  <p className="small muted">Yield {pct(item.dividendYield, 2)} · payout {pct(item.payoutRatio)} · debt/equity {num(item.debtToEquity, 1)} · revenue growth {pct(item.revenueGrowth)} · target {money(item.targetMeanPrice, 2)}</p>
                </>
              ) : (
                <div className="kpis">
                  <div className="kpi"><span>Yield</span><strong>{pct(item.dividendYield, 2)}</strong></div>
                  <div className="kpi"><span>Beta</span><strong>{num(item.beta)}</strong></div>
                  <div className="kpi"><span>P/E</span><strong>{num(item.trailingPE, 1)}</strong></div>
                  <div className="kpi"><span>{item.marketCap != null ? "Market cap" : "Assets"}</span><strong>{compact(item.marketCap ?? item.totalAssets)}</strong></div>
                </div>
              )}
              {item.qualityNotes.length > 0 ? <ul className="list">{item.qualityNotes.map((note) => <li key={note}>{note}</li>)}</ul> : null}
              {item.summary ? <p className="small muted">{item.summary.slice(0, 280)}…</p> : null}
            </div>
          ))}
        </div>
      ) : null}

      {tab === "optimize" && result.optimization ? (
        <div className="stack">
          <h3>{result.optimization.method}</h3>
          <p className="muted">Expected return {pct(result.optimization.expectedReturn)} · vol {pct(result.optimization.expectedVolatility)} · Sharpe {num(result.optimization.expectedSharpe)} · cash {pct(result.optimization.cashWeight)}</p>
          <ul className="list">{result.optimization.notes.map((note) => <li key={note}>{note}</li>)}</ul>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Ticker</th><th>Current equity sleeve</th><th>Target</th><th>Trade</th></tr></thead>
              <tbody>
                {result.optimization.trades.map((trade) => (
                  <tr key={trade.ticker}>
                    <td>{trade.ticker}</td>
                    <td>{pct(trade.currentWeight)}</td>
                    <td>{pct(trade.targetWeight)}</td>
                    <td>{trade.action} {pct(trade.deltaWeight)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>Alternative constructions</h3>
          {result.optimization.alternatives.map((alt) => (
            <p key={alt.method} className="muted">{alt.method}: Sharpe {num(alt.expectedSharpe)}, vol {pct(alt.expectedVolatility)}, weights {alt.weights.map((weight) => `${weight.label} ${pct(weight.weight)}`).join(", ")}</p>
          ))}
        </div>
      ) : null}

      {tab === "stress" ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Scenario</th><th>Estimated return</th><th>What it measures</th></tr></thead>
            <tbody>
              {result.sensitivities.scenarios.map((scenario) => (
                <tr key={scenario.name}>
                  <td>{scenario.name}</td>
                  <td>{pct(scenario.estimatedReturn)}</td>
                  <td>{scenario.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {result.warnings.map((warning) => <p key={warning} className="small muted">{warning}</p>)}
        </div>
      ) : null}
    </div>
  );
}

function ComparePanel({ compare }: { compare: CompareResult }) {
  const merged = useMemo(() => {
    const dates = compare.portfolios[0]?.curve.map((point) => point.date) ?? [];
    return dates.filter((_, index) => index % 4 === 0).map((date) => {
      const row: Record<string, string | number> = { date };
      for (const portfolio of compare.portfolios) {
        const point = portfolio.curve.find((item) => item.date === date);
        row[portfolio.name] = point?.equity ?? 1;
      }
      return row;
    });
  }, [compare]);
  const colors = ["#2ec4b6", "#e0b15a", "#7aa2ff", "#ef6b6b"];
  return (
    <div className="compare-grid">
      <p>Highest rating: <strong>{compare.winnerByRating}</strong> · Highest Sharpe: <strong>{compare.winnerBySharpe}</strong></p>
      <div className="chart">
        <ResponsiveContainer>
          <LineChart data={merged}>
            <CartesianGrid stroke="#27485c" strokeDasharray="3 3" />
            <XAxis dataKey="date" hide />
            <YAxis stroke="#8ea6b6" domain={["auto", "auto"]} />
            <Tooltip />
            <Legend />
            {compare.portfolios.map((portfolio, index) => (
              <Line key={portfolio.name} type="monotone" dataKey={portfolio.name} stroke={colors[index]} dot={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Metric</th>
              {compare.portfolios.map((portfolio) => <th key={portfolio.name}>{portfolio.name}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr><td>Rating</td>{compare.portfolios.map((p) => <td key={p.name}>{p.rating.grade} {p.rating.score}</td>)}</tr>
            <tr><td>CAGR</td>{compare.portfolios.map((p) => <td key={p.name}>{pct(p.metrics.cagr)}</td>)}</tr>
            <tr><td>Sharpe</td>{compare.portfolios.map((p) => <td key={p.name}>{num(p.metrics.sharpe)}</td>)}</tr>
            <tr><td>Max DD</td>{compare.portfolios.map((p) => <td key={p.name}>{pct(p.metrics.maxDrawdown)}</td>)}</tr>
            <tr><td>95% potential DD</td>{compare.portfolios.map((p) => <td key={p.name}>{pct(p.potentialDrawdown.monteCarloP95)}</td>)}</tr>
            <tr><td>Volatility</td>{compare.portfolios.map((p) => <td key={p.name}>{pct(p.metrics.volatility)}</td>)}</tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
