import { bearerToken } from "../../http/bearer-token";
import { errorBody } from "../../http/errors";
import { rateLimit } from "../../http/middlewares/rate-limit";
import { createRouter } from "../../http/router";
import { limits } from "../../lib/limits";
import { loadAccount } from "../auth/middleware";
import { type AccountService, accountService } from "../auth/service";
import { voiceMuteRoute, voiceTokenRoute } from "./route-definitions";
import { type VoiceService, voiceService } from "./service";

const tokenErrors = {
  INVALID_SESSION: { status: 401, message: "Session absente ou invalide" },
  VOICE_DISABLED: { status: 409, message: "L'hôte a désactivé le chat vocal" },
  ACCOUNT_MUTED: {
    status: 403,
    message: "Ton compte est rendu muet : tu ne peux pas rejoindre le chat vocal",
  },
  VOICE_UNAVAILABLE: { status: 503, message: "Le chat vocal n'est pas disponible" },
} as const;

const muteErrors = {
  INVALID_SESSION: tokenErrors.INVALID_SESSION,
  FORBIDDEN: { status: 403, message: "Seul l'hôte ou un modérateur peut couper un joueur" },
  PLAYER_NOT_FOUND: { status: 404, message: "Ce joueur n'est plus dans la salle" },
} as const;

export function createVoiceRoutes(
  service: VoiceService,
  accounts: Pick<AccountService, "authenticate"> = accountService,
) {
  const router = createRouter();
  router.use("/voice/token", rateLimit(limits.voiceRate));
  router.use("/voice/players/*", rateLimit(limits.voiceRate), loadAccount(accounts));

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

  return router
    .openapi(voiceMuteRoute, async (c) => {
      const { code, muted } = c.req.valid("json");
      const result = await service.setMuted({
        code,
        muted,
        targetId: c.req.valid("param").playerId,
        sessionToken: bearerToken(c),
        account: c.get("account"),
      });
      if (!result.ok) {
        const { status, message } = muteErrors[result.code];
        return c.json(errorBody(result.code, message), status);
      }
      return c.body(null, 204);
    })
    .openapi(voiceTokenRoute, async (c) => {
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
