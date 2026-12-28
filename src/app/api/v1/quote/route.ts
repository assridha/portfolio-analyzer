import { fetchHistory } from "@/lib/market/yahoo";
import { guard, jsonError } from "@/lib/http";
import { isValidTicker, normalizeTicker } from "@/lib/validate";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const limited = guard(request, 40);
  if (limited) return limited;
  const ticker = normalizeTicker(new URL(request.url).searchParams.get("ticker") ?? "");
  if (!isValidTicker(ticker)) return jsonError("A valid ticker is required.", 400);
  try {
    const history = await fetchHistory(ticker, 1);
    return Response.json(
      {
        ticker: history.ticker,
        name: history.name,
        price: history.price,
        currency: history.currency,
        quoteType: history.quoteType,
        asOf: history.bars[history.bars.length - 1]?.date ?? null,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Quote failed.", 404);
  }
}
