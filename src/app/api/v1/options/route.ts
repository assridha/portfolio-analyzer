import { fetchOptionChain, fetchOptionChainForExpiry } from "@/lib/market/yahoo";
import { guard, jsonError } from "@/lib/http";
import { isValidTicker, normalizeTicker } from "@/lib/validate";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const limited = guard(request, 20);
  if (limited) return limited;
  const url = new URL(request.url);
  const ticker = normalizeTicker(url.searchParams.get("ticker") ?? "");
  const expiry = url.searchParams.get("expiry");
  if (!isValidTicker(ticker)) return jsonError("A valid ticker is required.", 400);
  if (expiry && !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) return jsonError("expiry must be YYYY-MM-DD.", 400);
  try {
    if (expiry) {
      const contracts = await fetchOptionChainForExpiry(ticker, expiry);
      return Response.json({ ticker, expiry, contracts }, { headers: { "cache-control": "no-store" } });
    }
    const chain = await fetchOptionChain(ticker);
    return Response.json({ ticker, ...chain }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Option chain failed.", 404);
  }
}
