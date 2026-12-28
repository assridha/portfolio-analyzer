import { fetchFundamentals } from "@/lib/market/yahoo";
import { guard, jsonError } from "@/lib/http";
import { isValidTicker, normalizeTicker } from "@/lib/validate";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const limited = guard(request, 30);
  if (limited) return limited;
  const ticker = normalizeTicker(new URL(request.url).searchParams.get("ticker") ?? "");
  if (!isValidTicker(ticker)) return jsonError("A valid ticker is required.", 400);
  try {
    const fundamentals = await fetchFundamentals(ticker);
    return Response.json(fundamentals, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Fundamentals failed.", 404);
  }
}
