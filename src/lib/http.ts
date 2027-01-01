import { clientKey, rateLimit } from "./rateLimit";

export function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status, headers: { "cache-control": "no-store" } });
}

export function guard(request: Request, limit = 20): Response | null {
  if (!rateLimit(clientKey(request), limit)) {
    return jsonError("Rate limit exceeded. Try again in a minute.", 429);
  }
  return null;
}

export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > 40_000) throw new Error("Request body is too large.");
  if (!text.trim()) throw new Error("JSON body is required.");
  return JSON.parse(text) as unknown;
}
