import { comparePortfolios } from "@/lib/analyze";
import { guard, jsonError, readJson } from "@/lib/http";
import { parseCompareRequest } from "@/lib/validate";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const limited = guard(request, 8);
  if (limited) return limited;
  try {
    const body = parseCompareRequest(await readJson(request));
    const result = await comparePortfolios(body);
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Comparison failed.";
    return jsonError(message, 400);
  }
}
