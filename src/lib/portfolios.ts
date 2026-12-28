import { sql } from "./db";
import type { PortfolioInput } from "./types";
import { parsePortfolio } from "./validate";

const MAX_SAVED = 40;

interface SavedRow {
  name: string;
  payload: PortfolioInput | string;
  updated_at: string | Date;
}

function readPayload(payload: PortfolioInput | string): PortfolioInput {
  const raw = typeof payload === "string" ? (JSON.parse(payload) as unknown) : payload;
  return parsePortfolio(raw);
}

export async function listSavedPortfolios(owner: string): Promise<Array<PortfolioInput & { updatedAt: string }>> {
  const rows = await sql<SavedRow>(
    "select name, payload, updated_at from owned_portfolios where owner = $1 order by updated_at desc, name asc",
    [owner],
  );
  return rows.map((row) => ({
    ...readPayload(row.payload),
    updatedAt: new Date(row.updated_at).toISOString(),
  }));
}

export async function getSavedPortfolio(
  owner: string,
  name: string,
): Promise<(PortfolioInput & { updatedAt: string }) | null> {
  const rows = await sql<SavedRow>(
    "select name, payload, updated_at from owned_portfolios where owner = $1 and name = $2",
    [owner, name],
  );
  const row = rows[0];
  if (!row) return null;
  return { ...readPayload(row.payload), updatedAt: new Date(row.updated_at).toISOString() };
}

export async function savePortfolio(
  owner: string,
  raw: unknown,
): Promise<PortfolioInput & { updatedAt: string }> {
  const portfolio = parsePortfolio(raw);
  const name = portfolio.name ?? "Portfolio";
  const existing = await sql<{ name: string }>(
    "select name from owned_portfolios where owner = $1 and name = $2",
    [owner, name],
  );
  if (existing.length === 0) {
    const countRows = await sql<{ count: string | number }>(
      "select count(*) as count from owned_portfolios where owner = $1",
      [owner],
    );
    const count = Number(countRows[0]?.count ?? 0);
    if (count >= MAX_SAVED) {
      throw new Error(`You can store at most ${MAX_SAVED} portfolios.`);
    }
  }
  const rows = await sql<SavedRow>(
    `insert into owned_portfolios (owner, name, payload, updated_at)
     values ($1, $2, $3::jsonb, now())
     on conflict (owner, name) do update set payload = excluded.payload, updated_at = now()
     returning name, payload, updated_at`,
    [owner, name, JSON.stringify(portfolio)],
  );
  const row = rows[0];
  return { ...readPayload(row.payload), updatedAt: new Date(row.updated_at).toISOString() };
}

export async function deleteSavedPortfolio(owner: string, name: string): Promise<boolean> {
  const rows = await sql<{ name: string }>(
    "delete from owned_portfolios where owner = $1 and name = $2 returning name",
    [owner, name],
  );
  return rows.length > 0;
}
