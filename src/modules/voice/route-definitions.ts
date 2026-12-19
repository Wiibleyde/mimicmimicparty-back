import { createRoute, z } from "@hono/zod-openapi";
import { errorContent, invalidRequest, jsonContent, roomCodeSchema } from "../../http/openapi";

export const voiceTokenRoute = createRoute({
  method: "post",
  path: "/voice/token",
  security: [{ sessionToken: [] }],
  request: {
    body: { required: true, content: jsonContent(z.object({ code: roomCodeSchema })) },
  },
  responses: {
    200: {
      description:
        "Jeton LiveKit d'une minute, pour ce joueur et cette salle. Il ne donne pas le droit de parler : le back l'accorde une fois le joueur connecté",
      content: jsonContent(
        z.object({
          url: z.string().openapi({ example: "ws://localhost:7880" }),
          token: z.string(),
        }),
      ),
    },
    400: invalidRequest,
    401: {
      description: "`INVALID_SESSION` : pas un joueur de cette salle (ni spectateur, ni overlay)",
      content: errorContent,
    },
    403: { description: "`ACCOUNT_MUTED` : compte rendu muet", content: errorContent },
    409: { description: "`VOICE_DISABLED` : désactivé par l'hôte", content: errorContent },
    429: { description: "`TOO_MANY_REQUESTS`", content: errorContent },
    503: {
      description: "`VOICE_UNAVAILABLE` : chat vocal non configuré ou LiveKit injoignable",
      content: errorContent,
    },
  },
});

export const voiceMuteRoute = createRoute({
  method: "put",
  path: "/voice/players/{playerId}/mute",
  security: [{ sessionToken: [] }],
  request: {
    params: z.object({ playerId: z.uuid() }),
    body: {
      required: true,
      content: jsonContent(z.object({ code: roomCodeSchema, muted: z.boolean() })),
    },
  },
  responses: {
    204: { description: "Joueur coupé du vocal, ou rétabli. Diffusé par `players_updated`" },
    400: invalidRequest,
    401: { description: "`INVALID_SESSION`", content: errorContent },
    403: {
      description: "`FORBIDDEN` : ni l'hôte, ni un modérateur joueur de cette salle",
      content: errorContent,
    },
    404: { description: "`PLAYER_NOT_FOUND`", content: errorContent },
    429: { description: "`TOO_MANY_REQUESTS`", content: errorContent },
  },
});
