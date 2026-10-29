import { swaggerUI } from "@hono/swagger-ui";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { env } from "../lib/env";
import { errorBody, errorHandler, notFoundHandler } from "../lib/errors";
import { limits } from "../lib/limits";
import { roomRoutes } from "../modules/rooms/routes";
import { soundRoutes } from "../modules/sounds/routes";
import { wsRoutes } from "../ws/handler";
import { rateLimit } from "./middlewares/rate-limit";
import { requestLogger } from "./request-logger";
import { createRouter } from "./router";
import { healthRoutes } from "./routes/health";
import { httpTelemetry } from "./telemetry";

export const app = createRouter();

// limitLength 0 : on ignore le X-Request-Id envoyé par le client, l'identifiant est toujours généré.
app.use(requestId({ limitLength: 0 }));
app.use(httpTelemetry);
app.use(requestLogger);
const apiSecureHeaders = secureHeaders();
// Les sons sont lus par <audio> depuis l'origine du front, en requête no-cors : same-origin les bloquerait.
const mediaSecureHeaders = secureHeaders({ crossOriginResourcePolicy: "cross-origin" });
app.use((c, next) =>
  (c.req.path.startsWith("/sounds/") ? mediaSecureHeaders : apiSecureHeaders)(c, next),
);
app.use(cors({ origin: env.frontOrigin }));
app.use(rateLimit(limits.globalRate));
const globalBodyLimit = bodyLimit({
  maxSize: limits.bodyMaxBytes,
  onError: (c) => c.json(errorBody("PAYLOAD_TOO_LARGE", "Requête trop volumineuse"), 413),
});
// L'ajout d'un son a sa propre limite (5 Mio), appliquée après la vérification de la clé admin.
app.use((c, next) =>
  c.req.method === "POST" && c.req.path === "/admin/sounds" ? next() : globalBodyLimit(c, next),
);

app.route("/", healthRoutes);
app.route("/", roomRoutes);
app.route("/", soundRoutes);
app.route("/", wsRoutes);

app.doc("/openapi.json", {
  openapi: "3.0.0",
  info: { title: "MimicMimicParty API", version: "1.0.0" },
});
app.get("/docs", swaggerUI({ url: "/openapi.json" }));

app.notFound(notFoundHandler);
app.onError(errorHandler);
