import { bearerToken } from "../../http/bearer-token";
import { errorBody } from "../../http/errors";
import { rateLimit } from "../../http/middlewares/rate-limit";
import { createRouter } from "../../http/router";
import { limits } from "../../lib/limits";
import { voiceTokenRoute } from "./route-definitions";
import { type VoiceService, voiceService } from "./service";

const tokenErrors = {
  INVALID_SESSION: { status: 401, message: "Session absente ou invalide" },
  ACCOUNT_MUTED: {
    status: 403,
    message: "Ton compte est rendu muet : tu ne peux pas rejoindre le chat vocal",
  },
  VOICE_UNAVAILABLE: { status: 503, message: "Le chat vocal n'est pas disponible" },
} as const;

export function createVoiceRoutes(service: VoiceService) {
  const router = createRouter();
  router.use("/voice/token", rateLimit(limits.voiceRate));

  // Appelée par LiveKit : le corps brut est nécessaire pour vérifier la signature.
  router.post("/voice/webhook", async (c) => {
    const accepted = await service.receiveWebhook(
      await c.req.text(),
      c.req.header("Authorization"),
    );
    return accepted
      ? c.body(null, 204)
      : c.json(errorBody("INVALID_SIGNATURE", "Signature LiveKit absente ou invalide"), 401);
  });

  return router.openapi(voiceTokenRoute, async (c) => {
    const result = await service.token(c.req.valid("json").code, bearerToken(c));
    if (!result.ok) {
      const { status, message } = tokenErrors[result.code];
      return c.json(errorBody(result.code, message), status);
    }
    c.header("Cache-Control", "no-store");
    return c.json({ url: result.url, token: result.token }, 200);
  });
}

export const voiceRoutes = createVoiceRoutes(voiceService);
