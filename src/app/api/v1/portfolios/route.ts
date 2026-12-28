import { requireIdentity } from "../../../../../cursor/identity";
import { guard, jsonError, readJson } from "@/lib/http";
import { portfolioOwner } from "@/lib/portfolioOwner";
import { deleteSavedPortfolio, getSavedPortfolio, listSavedPortfolios, savePortfolio } from "@/lib/portfolios";

export const runtime = "nodejs";

const privateHeaders = { "cache-control": "private, no-store" };

async function viewer(request: Request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  return identity;
}

export async function GET(request: Request) {
  const limited = guard(request, 40);
  if (limited) return limited;
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  try {
    const owner = portfolioOwner(identity);
    const name = new URL(request.url).searchParams.get("name")?.trim() ?? "";
    if (name) {
      const portfolio = await getSavedPortfolio(owner, name);
      if (!portfolio) return jsonError("Saved portfolio not found.", 404);
      return Response.json(portfolio, { headers: privateHeaders });
    }
    const portfolios = await listSavedPortfolios(owner);
    return Response.json({ portfolios }, { headers: privateHeaders });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not load portfolios.", 500);
  }
}

export async function POST(request: Request) {
  const limited = guard(request, 20);
  if (limited) return limited;
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  try {
    const portfolio = await savePortfolio(portfolioOwner(identity), await readJson(request));
    return Response.json(portfolio, { headers: privateHeaders });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not save portfolio.", 400);
  }
}

export async function DELETE(request: Request) {
  const limited = guard(request, 20);
  if (limited) return limited;
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const name = new URL(request.url).searchParams.get("name")?.trim() ?? "";
  if (!name) return jsonError("A portfolio name is required.", 400);
  try {
    const deleted = await deleteSavedPortfolio(portfolioOwner(identity), name);
    if (!deleted) return jsonError("Saved portfolio not found.", 404);
    return Response.json({ deleted: true, name }, { headers: privateHeaders });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not delete portfolio.", 500);
  }
}
