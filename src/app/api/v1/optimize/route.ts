import { analyzePortfolio } from "@/lib/analyze";
import { guard, jsonError, readJson } from "@/lib/http";
import { parseAnalyzeRequest } from "@/lib/validate";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const limited = guard(request, 10);
  if (limited) return limited;
  try {
    const body = parseAnalyzeRequest(await readJson(request));
    const result = await analyzePortfolio({ ...body, includeOptimization: true });
    return Response.json(
      {
        portfolio: result.portfolio,
        rating: result.rating,
        optimization: result.optimization,
        warnings: result.warnings,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Optimization failed.";
    return jsonError(message, 400);
  }
}
