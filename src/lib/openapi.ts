export const openApiDocument = {
  openapi: "3.0.3",
  info: {
    title: "Portfolio Desk API",
    version: "1.0.0",
    description:
      "Risk-return analysis, comparison, Kelly rebalancing, fundamentals, and option-aware portfolio metrics for Grok Bot and other clients.",
  },
  paths: {
    "/api/v1/health": {
      get: { summary: "Liveness check", responses: { "200": { description: "OK" } } },
    },
    "/api/v1/analyze": {
      post: {
        summary: "Analyze one portfolio",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/AnalyzeRequest" },
              example: {
                name: "Core",
                cash: 5000,
                lookbackYears: 5,
                positions: [
                  { type: "equity", ticker: "AAPL", shares: 20 },
                  { type: "equity", ticker: "JNJ", shares: 15 },
                  {
                    type: "option",
                    underlying: "AAPL",
                    right: "call",
                    strike: 300,
                    expiry: "2027-01-15",
                    contracts: 1,
                    side: "long",
                  },
                ],
              },
            },
          },
        },
        responses: { "200": { description: "Full analysis payload" } },
      },
    },
    "/api/v1/compare": {
      post: {
        summary: "Compare two to four portfolios",
        responses: { "200": { description: "Side-by-side metrics and ratings" } },
      },
    },
    "/api/v1/optimize": {
      post: {
        summary: "Return the Kelly rebalance for a portfolio",
        responses: { "200": { description: "Optimization plan" } },
      },
    },
    "/api/v1/quote": {
      get: {
        summary: "Lookup a ticker",
        parameters: [{ name: "ticker", in: "query", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Quote and short history summary" } },
      },
    },
    "/api/v1/fundamentals": {
      get: {
        summary: "Company fundamentals",
        parameters: [{ name: "ticker", in: "query", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Fundamental snapshot" } },
      },
    },
    "/api/v1/portfolios": {
      get: {
        summary: "List the signed-in owner's saved portfolios, or fetch one by name",
        parameters: [{ name: "name", in: "query", required: false, schema: { type: "string" } }],
        responses: { "200": { description: "Saved portfolios" }, "401": { description: "Sign-in required" } },
      },
      post: {
        summary: "Save or replace a named portfolio for the signed-in owner",
        responses: { "200": { description: "Saved portfolio" }, "401": { description: "Sign-in required" } },
      },
      delete: {
        summary: "Delete one of the signed-in owner's saved portfolios by name",
        parameters: [{ name: "name", in: "query", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Deleted" }, "401": { description: "Sign-in required" } },
      },
    },
    "/api/v1/options": {
      get: {
        summary: "Listed option expirations and near-term chain",
        parameters: [{ name: "ticker", in: "query", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Option chain summary" } },
      },
    },
  },
  components: {
    schemas: {
      AnalyzeRequest: {
        type: "object",
        required: ["positions"],
        properties: {
          name: { type: "string" },
          cash: { type: "number" },
          benchmark: { type: "string" },
          lookbackYears: { type: "number" },
          riskFreeRate: { type: "number", nullable: true },
          positions: { type: "array", items: { type: "object" } },
        },
      },
    },
  },
};
