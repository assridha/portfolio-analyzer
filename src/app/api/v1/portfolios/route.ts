import { guard, jsonError, readJson } from "@/lib/http";
import { deleteSavedPortfolio, getSavedPortfolio, listSavedPortfolios, savePortfolio } from "@/lib/portfolios";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const limited = guard(request, 40);
  if (limited) return limited;
  try {
    const name = new URL(request.url).searchParams.get("name")?.trim() ?? "";
    if (name) {
      const portfolio = await getSavedPortfolio(name);
      if (!portfolio) return jsonError("Saved portfolio not found.", 404);
      return Response.json(portfolio, { headers: { "cache-control": "no-store" } });
    }
    const portfolios = await listSavedPortfolios();
    return Response.json({ portfolios }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not load portfolios.", 500);
  }
}

export async function POST(request: Request) {
  const limited = guard(request, 20);
  if (limited) return limited;
  try {
    const portfolio = await savePortfolio(await readJson(request));
    return Response.json(portfolio, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not save portfolio.", 400);
  }
}

export async function DELETE(request: Request) {
  const limited = guard(request, 20);
  if (limited) return limited;
  const name = new URL(request.url).searchParams.get("name")?.trim() ?? "";
  if (!name) return jsonError("A portfolio name is required.", 400);
  try {
    const deleted = await deleteSavedPortfolio(name);
    if (!deleted) return jsonError("Saved portfolio not found.", 404);
    return Response.json({ deleted: true, name }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not delete portfolio.", 500);
  }
}
