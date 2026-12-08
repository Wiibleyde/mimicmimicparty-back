import { createRoute, z } from "@hono/zod-openapi";
import { PLAYER_COLORS } from "../../game/runtime/room";
import { errorContent, roomCodeSchema } from "../../http/openapi";
import { limits } from "../../lib/limits";

const colorSchema = z.enum(PLAYER_COLORS);

const playerBody = {
  required: true,
  content: {
    "application/json": {
      schema: z.object({
        nickname: z
          .string()
          .trim()
          .min(1)
          .max(limits.nicknameMaxLength)
          .openapi({ example: "Alice" }),
        color: colorSchema.optional().openapi({
          description:
            "Unique dans la salle. Par défaut : `chart-1` à la création, première couleur libre pour rejoindre",
        }),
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
        color: colorSchema,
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

const roomPreviewSchema = z
  .object({
    code: z.string().openapi({ example: "12345" }),
    capacity: z.number().int(),
    hostNickname: z.string(),
    players: z.array(z.object({ nickname: z.string(), color: colorSchema })),
  })
  .openapi("RoomPreview");

const codeParams = z.object({ code: roomCodeSchema });

export const createRoomRoute = createRoute({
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

export const roomPreviewRoute = createRoute({
  method: "get",
  path: "/rooms/{code}",
  request: { params: codeParams },
  responses: {
    200: {
      description: "Salle qu'on peut rejoindre, avec les pseudos et couleurs déjà pris",
      content: { "application/json": { schema: roomPreviewSchema } },
    },
    400: { description: "Code invalide", content: errorContent },
    404: { description: "`ROOM_NOT_FOUND`", content: errorContent },
    409: { description: "`GAME_STARTED` ou `ROOM_FULL`", content: errorContent },
    429: { description: "`TOO_MANY_REQUESTS`", content: errorContent },
  },
});

export const joinRoomRoute = createRoute({
  method: "post",
  path: "/rooms/{code}/join",
  request: { params: codeParams, body: playerBody },
  responses: {
    201: {
      description: "Salle rejointe",
      content: { "application/json": { schema: admissionSchema } },
    },
    400: { description: "Code, pseudo ou couleur invalide", content: errorContent },
    404: { description: "`ROOM_NOT_FOUND`", content: errorContent },
    409: {
      description: "`GAME_STARTED`, `ROOM_FULL`, `NICKNAME_TAKEN` ou `COLOR_TAKEN`",
      content: errorContent,
    },
    429: { description: "`TOO_MANY_REQUESTS`", content: errorContent },
  },
});
