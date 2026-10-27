import { createRoute, z } from "@hono/zod-openapi";
import { type Admission, roomManager } from "../../game/runtime/room-manager";
import { createRouter } from "../../http/router";
import { errorBody, errorResponseSchema } from "../../lib/errors";

export const NICKNAME_MAX_LENGTH = 20;

const nicknameBody = {
  required: true,
  content: {
    "application/json": {
      schema: z.object({
        nickname: z.string().trim().min(1).max(NICKNAME_MAX_LENGTH).openapi({ example: "Alice" }),
      }),
    },
  },
};

const admissionSchema = z
  .object({
    code: z.string().openapi({ example: "12345" }),
    playerId: z.string(),
    hostId: z.string(),
    players: z.array(z.object({ id: z.string(), nickname: z.string() })),
    token: z
      .string()
      .openapi({ description: "À passer à `/ws?token=`, usage unique, expire en 30 s" }),
  })
  .openapi("RoomAdmission");

const errorContent = { "application/json": { schema: errorResponseSchema } };

const createRoomRoute = createRoute({
  method: "post",
  path: "/rooms/create",
  request: { body: nicknameBody },
  responses: {
    201: {
      description: "Salle créée, le créateur en est l'hôte",
      content: { "application/json": { schema: admissionSchema } },
    },
    400: { description: "Pseudo invalide", content: errorContent },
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
    body: nicknameBody,
  },
  responses: {
    201: {
      description: "Salle rejointe",
      content: { "application/json": { schema: admissionSchema } },
    },
    400: { description: "Code ou pseudo invalide", content: errorContent },
    404: { description: "`ROOM_NOT_FOUND`", content: errorContent },
    409: {
      description: "`GAME_STARTED`, `ROOM_FULL` ou `NICKNAME_TAKEN`",
      content: errorContent,
    },
  },
});

const joinErrors = {
  ROOM_NOT_FOUND: { status: 404, message: "Aucune salle ne correspond à ce code" },
  GAME_STARTED: { status: 409, message: "La partie a déjà commencé" },
  ROOM_FULL: { status: 409, message: "La salle est pleine" },
  NICKNAME_TAKEN: { status: 409, message: "Ce pseudo est déjà pris dans la salle" },
} as const;

function toBody({ room, playerId, token }: Admission) {
  return { code: room.code, playerId, hostId: room.hostId, players: room.players, token };
}

export const roomRoutes = createRouter()
  .openapi(createRoomRoute, (c) =>
    c.json(toBody(roomManager.create(c.req.valid("json").nickname)), 201),
  )
  .openapi(joinRoomRoute, (c) => {
    const joined = roomManager.join(c.req.valid("param").code, c.req.valid("json").nickname);
    if (!joined.ok) {
      const { status, message } = joinErrors[joined.code];
      return c.json(errorBody(joined.code, message), status);
    }
    return c.json(toBody(joined), 201);
  });
