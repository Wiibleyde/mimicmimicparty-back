import { createRoute, z } from "@hono/zod-openapi";
import { errorContent, roomCodeSchema } from "../../http/openapi";
import { sessionSecurity, unauthenticated } from "../auth/route-definitions";

export const inviteRoute = createRoute({
  method: "post",
  path: "/rooms/{code}/invitations",
  security: sessionSecurity,
  request: {
    params: z.object({ code: roomCodeSchema }),
    body: {
      required: true,
      content: { "application/json": { schema: z.object({ userId: z.uuid() }) } },
    },
  },
  responses: {
    201: {
      description:
        "Invitation envoyée à l'ami par `/ws/account`. Elle expire au bout de 5 min, au lancement de la partie ou à la fermeture de la salle",
      content: {
        "application/json": {
          schema: z.object({
            invitationId: z.uuid(),
            expiresAt: z.number().int().openapi({ description: "Horodatage en ms" }),
          }),
        },
      },
    },
    400: { description: "`INVALID_REQUEST`", content: errorContent },
    401: unauthenticated,
    403: { description: "`NOT_IN_ROOM` : vous n'êtes pas dans cette salle", content: errorContent },
    404: {
      description: "`ROOM_NOT_FOUND` ou `FRIEND_NOT_FOUND` (ce compte n'est pas votre ami)",
      content: errorContent,
    },
    409: {
      description: "`GAME_STARTED`, `ROOM_FULL`, `ALREADY_IN_ROOM` ou `FRIEND_OFFLINE`",
      content: errorContent,
    },
    429: { description: "`TOO_MANY_REQUESTS`", content: errorContent },
  },
});
