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
import { takeRoutes } from "../modules/takes/routes";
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
// Sons et prises sont lus par <audio> depuis l'origine du front, en requête no-cors : same-origin les bloquerait.
const mediaSecureHeaders = secureHeaders({ crossOriginResourcePolicy: "cross-origin" });
const TAKE_PATH = /^\/rooms\/[^/]+\/rounds\/[^/]+\/takes\//;
const isMedia = (method: string, path: string) =>
  path.startsWith("/sounds/") || (method === "GET" && TAKE_PATH.test(path));
app.use((c, next) =>
  (isMedia(c.req.method, c.req.path) ? mediaSecureHeaders : apiSecureHeaders)(c, next),
);
app.use(cors({ origin: env.frontOrigin }));
app.use(rateLimit(limits.globalRate));
const globalBodyLimit = bodyLimit({
  maxSize: limits.bodyMaxBytes,
  onError: (c) => c.json(errorBody("PAYLOAD_TOO_LARGE", "Requête trop volumineuse"), 413),
});
// L'ajout d'un son (5 Mio, après la vérification de la clé admin) et l'envoi d'une prise (512 Kio) ont leur propre limite.
const OWN_BODY_LIMIT = /^\/(admin\/sounds|rooms\/\d{5}\/rounds\/[^/]+\/take)$/;
app.use((c, next) =>
  c.req.method === "POST" && OWN_BODY_LIMIT.test(c.req.path) ? next() : globalBodyLimit(c, next),
);

app.route("/", healthRoutes);
app.route("/", roomRoutes);
app.route("/", soundRoutes);
app.route("/", takeRoutes);
app.route("/", wsRoutes);

app.doc("/openapi.json", {
  openapi: "3.0.0",
  info: { title: "MimicMimicParty API", version: "1.0.0" },
});
app.get("/docs", swaggerUI({ url: "/openapi.json" }));

app.notFound(notFoundHandler);
app.onError(errorHandler);
