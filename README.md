# Portfolio Desk

A stock portfolio analyzer for building a mix with a deliberate risk-return balance.

Enter public tickers, share counts, cash, and optional option contracts. The desk pulls delayed public prices, dividends, fundamentals, and listed option chains, then reports:

- Total return with dividends, CAGR, Sharpe, Sortino, Calmar, Omega, Treynor, and information ratio
- Historical max drawdown and a bootstrap estimate of one-year potential drawdown
- VaR, CVaR, ulcer index, capture ratios, correlation, and risk contribution
- Factor sensitivities to market beta, rates, size, value, momentum, dollar, oil, and gold
- Company fundamentals when the holding is an operating company
- Half-Kelly rebalancing, plus max-Sharpe, minimum-variance, and risk-parity alternatives
- Side-by-side comparison of saved compositions
- A cash-covered put tab that prices an OTM put sale and roll from volatility, stock return over the hold, OTM percent, and DTE when sold and rolled, then reports cycle and annualized ROI
- A JSON API for Grok Bot: `/api/v1/analyze`, `/api/v1/compare`, `/api/v1/optimize`, and `/api/v1/portfolios` to save, list, and delete compositions for the signed-in owner

## Run

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). API notes are at `/api-docs`.

## Data

Live analysis uses Yahoo Finance public chart, quote, and option endpoints plus FRED Treasury rates. Quotes can be delayed. Option marks use the listed mid or last when available, otherwise Black-Scholes.

This is educational software, not investment advice.
