import { createRoute, z } from "@hono/zod-openapi";
import { type Admission, PLAYER_COLORS, roomManager } from "../../game/runtime/room-manager";
import { rateLimit } from "../../http/middlewares/rate-limit";
import { createRouter } from "../../http/router";
import { errorBody, errorResponseSchema } from "../../lib/errors";
import { limits } from "../../lib/limits";

export const NICKNAME_MAX_LENGTH = 20;

const playerBody = {
  required: true,
  content: {
    "application/json": {
      schema: z.object({
        nickname: z.string().trim().min(1).max(NICKNAME_MAX_LENGTH).openapi({ example: "Alice" }),
        color: z.enum(PLAYER_COLORS).optional().openapi({ description: "`chart-1` par défaut" }),
      }),
    },
  },
};

const admissionSchema = z
  .object({
    code: z.string().openapi({ example: "12345" }),
    playerId: z.string(),
    hostId: z.string(),
    players: z.array(
      z.object({
        id: z.string(),
        nickname: z.string(),
        color: z.enum(PLAYER_COLORS),
        lobbyReady: z.boolean().openapi({ description: "Prêt en lobby, voir `lobby_ready`" }),
        connected: z.boolean().openapi({ description: "`false` pendant le délai de reconnexion" }),
      }),
    ),
    token: z
      .string()
      .openapi({ description: "À passer à `/ws?token=`, usage unique, expire en 30 s" }),
    sessionToken: z.string().openapi({
      description:
        "Pour se reconnecter via le message `rejoin`, valable tant que le joueur est dans la salle",
    }),
  })
  .openapi("RoomAdmission");

const errorContent = { "application/json": { schema: errorResponseSchema } };

const createRoomRoute = createRoute({
  method: "post",
  path: "/rooms/create",
  request: { body: playerBody },
  responses: {
    201: {
      description: "Salle créée, le créateur en est l'hôte",
      content: { "application/json": { schema: admissionSchema } },
    },
    400: { description: "Pseudo ou couleur invalide", content: errorContent },
    429: { description: "`TOO_MANY_REQUESTS`", content: errorContent },
  },
});

const joinRoomRoute = createRoute({
  method: "post",
  path: "/rooms/{code}/join",
  request: {
    params: z.object({
      code: z
        .string()
        .regex(/^\d{5}$/)
        .openapi({ example: "12345" }),
    }),
    body: playerBody,
  },
  responses: {
    201: {
      description: "Salle rejointe",
      content: { "application/json": { schema: admissionSchema } },
    },
    400: { description: "Code, pseudo ou couleur invalide", content: errorContent },
    404: { description: "`ROOM_NOT_FOUND`", content: errorContent },
    409: {
      description: "`GAME_STARTED`, `ROOM_FULL` ou `NICKNAME_TAKEN`",
      content: errorContent,
    },
    429: { description: "`TOO_MANY_REQUESTS`", content: errorContent },
  },
});

const joinErrors = {
  ROOM_NOT_FOUND: { status: 404, message: "Aucune salle ne correspond à ce code" },
  GAME_STARTED: { status: 409, message: "La partie a déjà commencé" },
  ROOM_FULL: { status: 409, message: "La salle est pleine" },
  NICKNAME_TAKEN: { status: 409, message: "Ce pseudo est déjà pris dans la salle" },
} as const;

function toBody({ room, playerId, token, sessionToken }: Admission) {
  return {
    code: room.code,
    playerId,
    hostId: room.hostId,
    players: room.players,
    token,
    sessionToken,
  };
}

const router = createRouter();
router.use("/rooms/create", rateLimit(limits.createRoomRate));
router.use("/rooms/:code/join", rateLimit(limits.joinRoomRate));

export const roomRoutes = router
  .openapi(createRoomRoute, (c) => {
    const { nickname, color } = c.req.valid("json");
    return c.json(toBody(roomManager.create(nickname, color)), 201);
  })
  .openapi(joinRoomRoute, (c) => {
    const { nickname, color } = c.req.valid("json");
    const joined = roomManager.join(c.req.valid("param").code, nickname, color);
    if (!joined.ok) {
      const { status, message } = joinErrors[joined.code];
      return c.json(errorBody(joined.code, message), status);
    }
    return c.json(toBody(joined), 201);
  });
