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
    429: { description: "`TOO_MANY_REQUESTS`", content: errorContent },
    503: {
      description: "`VOICE_UNAVAILABLE` : chat vocal non configuré ou LiveKit injoignable",
      content: errorContent,
    },
  },
});
