import { clamp } from "./math";
import type { AnalyzeResult, RatingBreakdown } from "./types";

function gradeFor(score: number): { grade: string; label: string } {
  if (score >= 85) return { grade: "A", label: "Robust" };
  if (score >= 75) return { grade: "B", label: "Solid" };
  if (score >= 65) return { grade: "C", label: "Workable" };
  if (score >= 50) return { grade: "D", label: "Fragile" };
  return { grade: "F", label: "Unbalanced" };
}

export function ratePortfolio(result: Omit<AnalyzeResult, "rating">): RatingBreakdown {
  const m = result.metrics;
  const sharpeScore = clamp(((m.sharpe + 0.2) / 1.6) * 100, 0, 100);
  const sortinoScore = clamp(((m.sortino + 0.2) / 2.2) * 100, 0, 100);
  const returnScore = 0.6 * sharpeScore + 0.4 * sortinoScore;

  const ddScore = clamp(100 - Math.abs(m.maxDrawdown) * 180, 0, 100);
  const potentialScore = clamp(100 - Math.abs(result.potentialDrawdown.monteCarloP95) * 140, 0, 100);
  const cvarScore = clamp(100 - m.cvar95 * 1800, 0, 100);
  const riskScore = 0.4 * ddScore + 0.35 * potentialScore + 0.25 * cvarScore;

  const etfShare = result.holdings
    .filter((holding) => holding.kind === "equity" && holding.sector === "ETF")
    .reduce((acc, holding) => acc + Math.max(holding.weight, 0), 0);
  const effective = result.allocation.effectiveHoldings + (etfShare > 0.4 ? 2.5 : 0);
  const maxWeight = result.allocation.maxWeight;
  const divScore = clamp((effective / 8) * 100, 0, 100);
  const concScore = clamp(100 - Math.max(0, maxWeight - 0.25) * 180, 0, 100);
  const sectorMax = Math.max(0, ...result.allocation.bySector.map((row) => row.weight));
  const sectorScore = clamp(100 - Math.max(0, sectorMax - 0.35) * 180, 0, 100);
  const diversificationScore = 0.4 * divScore + 0.35 * concScore + 0.25 * sectorScore;

  const beta = Math.abs(m.beta ?? 1);
  const betaScore = clamp(100 - Math.abs(beta - 1) * 70, 0, 100);
  const rateShock = Math.abs(result.sensitivities.rateShock100bp ?? 0);
  const rateScore = clamp(100 - rateShock * 400, 0, 100);
  const factorScore = 0.6 * betaScore + 0.4 * rateScore;

  const qualityScores = result.fundamentals
    .map((row) => row.qualityScore)
    .filter((value): value is number => value != null);
  const fundamentalScore =
    qualityScores.length === 0
      ? 68
      : qualityScores.reduce((acc, value) => acc + value, 0) / qualityScores.length;

  const yieldScore = clamp(45 + result.income.portfolioDividendYield * 1400, 35, 100);
  const incomeScore = result.income.portfolioDividendYield > 0 ? yieldScore : 50;

  const pillars = [
    {
      name: "Risk-adjusted return",
      score: Math.round(returnScore),
      weight: 0.25,
      note: `Sharpe ${m.sharpe.toFixed(2)}, Sortino ${m.sortino.toFixed(2)}.`,
    },
    {
      name: "Drawdown and tail risk",
      score: Math.round(riskScore),
      weight: 0.22,
      note: `Historical max drawdown ${(m.maxDrawdown * 100).toFixed(1)}%, 95% potential ${(result.potentialDrawdown.monteCarloP95 * 100).toFixed(1)}%.`,
    },
    {
      name: "Diversification",
      score: Math.round(diversificationScore),
      weight: 0.2,
      note: `${effective.toFixed(1)} effective holdings, largest weight ${(maxWeight * 100).toFixed(1)}%.`,
    },
    {
      name: "Factor balance",
      score: Math.round(factorScore),
      weight: 0.13,
      note: `Beta ${(m.beta ?? 0).toFixed(2)}, estimated +100 bp rate shock ${((result.sensitivities.rateShock100bp ?? 0) * 100).toFixed(1)}%.`,
    },
    {
      name: "Fundamental quality",
      score: Math.round(fundamentalScore),
      weight: 0.12,
      note:
        qualityScores.length === 0
          ? "No company fundamentals applied."
          : `Average quality score ${fundamentalScore.toFixed(0)} across covered companies.`,
    },
    {
      name: "Income",
      score: Math.round(incomeScore),
      weight: 0.08,
      note: `Portfolio dividend yield ${(result.income.portfolioDividendYield * 100).toFixed(2)}%.`,
    },
  ];

  const score = Math.round(pillars.reduce((acc, pillar) => acc + pillar.score * pillar.weight, 0));
  const { grade, label } = gradeFor(score);
  const strengths: string[] = [];
  const risks: string[] = [];
  if (m.sharpe >= 0.8) strengths.push("Risk-adjusted return is competitive versus cash and a typical equity benchmark.");
  if (Math.abs(m.maxDrawdown) < 0.2) strengths.push("Historical peak-to-trough loss stayed contained.");
  if (effective >= 6 && maxWeight <= 0.25) strengths.push("Capital is spread across enough independent holdings.");
  if ((m.downsideCapture ?? 1) < 0.9) strengths.push("The book has captured less of the benchmark's down moves than its up moves.");
  if (result.income.portfolioDividendYield >= 0.02) strengths.push("Dividends make a visible contribution to total return.");
  if (m.sharpe < 0.3) risks.push("Sharpe ratio is thin after the risk-free rate.");
  if (Math.abs(m.maxDrawdown) > 0.35) risks.push("The historical path includes a deep drawdown.");
  if (maxWeight > 0.3) risks.push("A single holding dominates portfolio risk.");
  if (sectorMax > 0.45) risks.push("Sector concentration can overwhelm name-level diversification.");
  if ((m.beta ?? 1) > 1.25) risks.push("Market beta is high, so equity shocks hit harder.");
  if (Math.abs(result.potentialDrawdown.monteCarloP95) > 0.3) {
    risks.push("Forward-looking 95% potential drawdown is large relative to a balanced mandate.");
  }
  if (result.options.length > 0) {
    risks.push("Option legs add path dependency, gap risk, and Greek exposure that share counts alone do not show.");
  }
  if (strengths.length === 0) strengths.push("The mix is investable, but no pillar is clearly outstanding.");
  if (risks.length === 0) risks.push("No single risk flag dominates; keep monitoring correlation and concentration.");

  const summary = `${result.portfolio.name} scores ${score}/100 (${grade}, ${label}). The rating blends realized risk-adjusted return, drawdown, diversification, factor sensitivity, fundamentals, and dividend income.`;
  return { score, grade, label, summary, pillars, strengths, risks };
}
