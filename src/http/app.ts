import { swaggerUI } from "@hono/swagger-ui";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";

const healthRoute = createRoute({
  method: "get",
  path: "/health",
  responses: {
    200: {
      description: "Le serveur répond",
      content: {
        "application/json": { schema: z.object({ status: z.literal("ok") }) },
      },
    },
  },
});

export const app = new OpenAPIHono();

app.openapi(healthRoute, (c) => c.json({ status: "ok" as const }, 200));

app.doc("/openapi.json", {
  openapi: "3.0.0",
  info: { title: "MimicMimicParty API", version: "1.0.0" },
});

app.get("/docs", swaggerUI({ url: "/openapi.json" }));
