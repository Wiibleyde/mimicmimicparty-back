import { swaggerUI } from "@hono/swagger-ui";
import { cors } from "hono/cors";
import { requestId } from "hono/request-id";
import { env } from "../lib/env";
import { errorHandler, notFoundHandler } from "../lib/errors";
import { roomRoutes } from "../modules/rooms/routes";
import { wsRoutes } from "../ws/handler";
import { requestLogger } from "./request-logger";
import { createRouter } from "./router";
import { healthRoutes } from "./routes/health";

export const app = createRouter();

// limitLength 0 : on ignore le X-Request-Id envoyé par le client, l'identifiant est toujours généré.
app.use(requestId({ limitLength: 0 }));
app.use(requestLogger);
app.use(cors({ origin: env.frontOrigin }));

app.route("/", healthRoutes);
app.route("/", roomRoutes);
app.route("/", wsRoutes);

app.doc("/openapi.json", {
  openapi: "3.0.0",
  info: { title: "MimicMimicParty API", version: "1.0.0" },
});
app.get("/docs", swaggerUI({ url: "/openapi.json" }));

app.notFound(notFoundHandler);
app.onError(errorHandler);
