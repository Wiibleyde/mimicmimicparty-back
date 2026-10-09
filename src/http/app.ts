import { swaggerUI } from "@hono/swagger-ui";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { wsRoutes } from "../ws/handler";
import { errorHandler, notFoundHandler } from "./errors";
import { createRouter } from "./router";
import { healthRoutes } from "./routes/health";

const frontOrigin = process.env.FRONT_ORIGIN ?? "http://localhost:5173";

export const app = createRouter();

app.use(logger());
app.use(cors({ origin: frontOrigin }));

app.route("/", healthRoutes);
app.route("/", wsRoutes);

app.doc("/openapi.json", {
  openapi: "3.0.0",
  info: { title: "MimicMimicParty API", version: "1.0.0" },
});
app.get("/docs", swaggerUI({ url: "/openapi.json" }));

app.notFound(notFoundHandler);
app.onError(errorHandler);
