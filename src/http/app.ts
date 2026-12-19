import { swaggerUI } from "@hono/swagger-ui";
import { cors } from "hono/cors";
import { requestId } from "hono/request-id";
import { env } from "../lib/env";
import { limits } from "../lib/limits";
import { auditRoutes } from "../modules/audit/routes";
import { SESSION_COOKIE } from "../modules/auth/cookie";
import { authRoutes } from "../modules/auth/routes";
import { friendRoutes } from "../modules/friends/routes";
import { healthRoutes } from "../modules/health/routes";
import { invitationRoutes } from "../modules/invitations/routes";
import { moderationRoutes } from "../modules/moderation/routes";
import { personalPackRoutes } from "../modules/packs/personal-routes";
import { packRoutes } from "../modules/packs/routes";
import { packShareRoutes } from "../modules/packs/share-routes";
import { packShopRoutes } from "../modules/packs/shop-routes";
import { profileRoutes } from "../modules/profile/routes";
import { reportRoutes } from "../modules/reports/routes";
import { roomRoutes } from "../modules/rooms/routes";
import { playerSoundRoutes } from "../modules/sounds/player-routes";
import { soundRoutes } from "../modules/sounds/routes";
import { authorSubmissionRoutes } from "../modules/submissions/author-routes";
import { submissionRoutes } from "../modules/submissions/routes";
import { takeRoutes } from "../modules/takes/routes";
import { voiceRoutes } from "../modules/voice/routes";
import { accountWsRoutes } from "../ws/account-handler";
import { audienceWsRoutes } from "../ws/audience-handler";
import { wsRoutes } from "../ws/handler";
import { errorHandler, notFoundHandler } from "./errors";
import { appBodyLimit } from "./middlewares/body-limit";
import { requireOriginWithCookie } from "./middlewares/origin-check";
import { rateLimit } from "./middlewares/rate-limit";
import { requestLogger } from "./middlewares/request-logger";
import { appSecureHeaders } from "./middlewares/secure-headers";
import { httpTelemetry } from "./middlewares/telemetry";
import { createRouter } from "./router";

export const app = createRouter();

// limitLength 0 : on ignore le X-Request-Id envoyé par le client, l'identifiant est toujours généré.
app.use(requestId({ limitLength: 0 }));
app.use(httpTelemetry);
app.use(requestLogger);
app.use(appSecureHeaders);
app.use(cors({ origin: env.frontOrigin, credentials: true }));
app.use(rateLimit(limits.globalRate));
app.use(appBodyLimit);
app.use(requireOriginWithCookie({ origin: () => env.frontOrigin, cookie: SESSION_COOKIE }));

app.route("/", healthRoutes);
app.route("/", authRoutes);
app.route("/", profileRoutes);
app.route("/", friendRoutes);
app.route("/", invitationRoutes);
app.route("/", roomRoutes);
app.route("/", soundRoutes);
app.route("/", playerSoundRoutes);
app.route("/", packRoutes);
app.route("/", personalPackRoutes);
app.route("/", packShareRoutes);
app.route("/", packShopRoutes);
app.route("/", submissionRoutes);
app.route("/", authorSubmissionRoutes);
app.route("/", reportRoutes);
app.route("/", moderationRoutes);
app.route("/", auditRoutes);
app.route("/", takeRoutes);
app.route("/", voiceRoutes);
app.route("/", wsRoutes);
app.route("/", accountWsRoutes);
app.route("/", audienceWsRoutes);

app.doc("/openapi.json", {
  openapi: "3.0.0",
  info: { title: "MimicMimicParty API", version: "1.0.0" },
});
app.get("/docs", swaggerUI({ url: "/openapi.json" }));

app.notFound(notFoundHandler);
app.onError(errorHandler);
