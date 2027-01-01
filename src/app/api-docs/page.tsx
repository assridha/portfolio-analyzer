import Link from "next/link";

export default function ApiDocsPage() {
  return (
    <main className="app-shell">
      <div className="topbar">
        <div className="brand">
          <h1>Portfolio Desk API</h1>
          <p>JSON endpoints for Grok Bot and other clients. Send a portfolio, receive ratings, risk metrics, Kelly trades, and sensitivities.</p>
        </div>
        <div className="nav">
          <Link href="/">Back to analyzer</Link>
        </div>
      </div>
      <section className="panel stack">
        <p className="muted">Machine-readable spec: <a href="/api/v1/openapi">/api/v1/openapi</a></p>
        <h2>Analyze</h2>
        <pre>{`POST /api/v1/analyze
{
  "name": "Core",
  "cash": 5000,
  "benchmark": "SPY",
  "lookbackYears": 5,
  "positions": [
    { "type": "equity", "ticker": "AAPL", "shares": 20 },
    { "type": "equity", "ticker": "JNJ", "weight": 0.25 },
    {
      "type": "option",
      "underlying": "AAPL",
      "right": "call",
      "strike": 300,
      "expiry": "2027-01-15",
      "contracts": 1,
      "side": "long"
    }
  ]
}`}</pre>
        <h2>Compare</h2>
        <pre>{`POST /api/v1/compare
{
  "portfolios": [
    { "name": "A", "positions": [{ "type": "equity", "ticker": "VTI", "shares": 10 }] },
    { "name": "B", "positions": [{ "type": "equity", "ticker": "SCHD", "shares": 20 }] }
  ]
}`}</pre>
        <h2>Optimize</h2>
        <pre>{`POST /api/v1/optimize
{ "positions": [{ "type": "equity", "ticker": "MSFT", "shares": 8 }, { "type": "equity", "ticker": "BND", "shares": 20 }] }`}</pre>
        <h2>Saved portfolios</h2>
        <pre>{`POST /api/v1/portfolios
{
  "name": "Core",
  "cash": 5000,
  "positions": [{ "type": "equity", "ticker": "AAPL", "shares": 20 }]
}

GET /api/v1/portfolios
GET /api/v1/portfolios?name=Core
DELETE /api/v1/portfolios?name=Core`}</pre>
        <p className="muted">Saving a portfolio stores it for the signed-in owner, so it appears in the analyzer and can be loaded again later. Saving the same name replaces the earlier composition. A Grok Bot call has to reach the app as that same signed-in owner.</p>
        <h2>Lookups</h2>
        <pre>{`GET /api/v1/quote?ticker=AAPL
GET /api/v1/fundamentals?ticker=AAPL
GET /api/v1/options?ticker=AAPL
GET /api/v1/health`}</pre>
        <p className="muted">Quotes are delayed public market data. The API is rate-limited and intended for analysis, not order routing.</p>
      </section>
    </main>
  );
}
