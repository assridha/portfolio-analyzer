export async function GET() {
  return Response.json(
    { ok: true, service: "portfolio-desk", time: new Date().toISOString() },
    { headers: { "cache-control": "no-store" } },
  );
}
