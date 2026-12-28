import { analyzePortfolio } from "@/lib/analyze";
import { guard, jsonError, readJson } from "@/lib/http";
import { parseAnalyzeRequest } from "@/lib/validate";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const limited = guard(request, 12);
  if (limited) return limited;
  try {
    const body = parseAnalyzeRequest(await readJson(request));
    const result = await analyzePortfolio(body);
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Analysis failed.";
    const status = message.includes("JSON") ? 400 : 400;
    return jsonError(message, status);
  }
}
