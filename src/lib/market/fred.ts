import { cacheGet, cacheSet } from "./cache";

async function latestFred(series: string): Promise<number | null> {
  const key = `fred:${series}`;
  const cached = cacheGet<number>(key);
  if (cached != null) return cached;
  const response = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(series)}`, {
    cache: "no-store",
  });
  if (!response.ok) return null;
  const text = await response.text();
  const lines = text.trim().split(/\r?\n/);
  for (let i = lines.length - 1; i >= 1; i -= 1) {
    const [, raw] = lines[i].split(",");
    const value = Number(raw);
    if (Number.isFinite(value)) {
      cacheSet(key, value / 100, 6 * 60 * 60 * 1000);
      return value / 100;
    }
  }
  return null;
}

export async function fetchRiskFreeRate(): Promise<{ rate: number; source: string }> {
  try {
    const tbill = await latestFred("DTB3");
    if (tbill != null) return { rate: tbill, source: "FRED 3-month Treasury bill (DTB3)" };
  } catch {
    // Fall through to the long-rate backup, then the default.
  }
  try {
    const tenYear = await latestFred("DGS10");
    if (tenYear != null) return { rate: tenYear, source: "FRED 10-year Treasury yield (DGS10)" };
  } catch {
    // Use the conservative default below.
  }
  return { rate: 0.04, source: "Default 4% fallback" };
}

export async function fetchTenYearYield(): Promise<number | null> {
  try {
    return await latestFred("DGS10");
  } catch {
    return null;
  }
}
