import { createRoute, z } from "@hono/zod-openapi";
import { isValidNickname } from "../../game/runtime/nickname";
import { PLAYER_COLORS } from "../../game/runtime/room";
import { errorContent, jsonContent, roomCodeSchema } from "../../http/openapi";
import { limits } from "../../lib/limits";
import { sessionSecurity } from "../auth/route-definitions";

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
          .refine(isValidNickname, "caractères de contrôle ou pseudo vide une fois normalisé")
          .optional()
          .openapi({
            example: "Alice",
            description:
              "Obligatoire pour un invité. Ignoré pour un joueur connecté, qui prend le pseudo de son compte",
          }),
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
        userId: z.uuid().nullable().openapi({ description: "`null` pour un invité" }),
        avatarUrl: z
          .string()
          .nullable()
          .openapi({ description: "Chemin de l'avatar sur cette API, `null` sans avatar" }),
        lobbyReady: z.boolean().openapi({ description: "Prêt en lobby, voir `lobby_ready`" }),
        connected: z.boolean().openapi({ description: "`false` pendant le délai de reconnexion" }),
        voiceMuted: z
          .boolean()
          .openapi({ description: "Coupé du chat vocal par l'hôte ou un modérateur" }),
        cameraOn: z.boolean().openapi({ description: "Caméra allumée, montrée à son tour" }),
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

export const overlayTokenRoute = createRoute({
  method: "get",
  path: "/rooms/{code}/overlay",
  security: [{ sessionToken: [] }],
  request: { params: codeParams },
  responses: {
    200: {
      description: "Jeton de lecture seule de l'overlay, à mettre dans l'URL de la source OBS",
      content: jsonContent(z.object({ token: z.string() }).openapi("OverlayToken")),
    },
    400: { description: "Code invalide", content: errorContent },
    401: { description: "`INVALID_SESSION`", content: errorContent },
    403: { description: "`NOT_HOST`", content: errorContent },
    429: { description: "`TOO_MANY_REQUESTS`", content: errorContent },
  },
});

export const watchRoomRoute = createRoute({
  method: "post",
  path: "/rooms/{code}/watch",
  request: {
    params: codeParams,
    body: {
      required: true,
      content: jsonContent(
        z.object({
          nickname: z
            .string()
            .trim()
            .min(1)
            .max(limits.nicknameMaxLength)
            .refine(isValidNickname, "caractères de contrôle ou pseudo vide une fois normalisé")
            .optional(),
        }),
      ),
    },
  },
  responses: {
    201: {
      description: "Place de spectateur, sans compte ni micro",
      content: jsonContent(
        z
          .object({
            code: z.string().openapi({ example: "12345" }),
            spectatorId: z.string(),
            nickname: z.string().nullable(),
            sessionToken: z
              .string()
              .openapi({ description: "À envoyer dans `rejoin` après l'ouverture de `/ws/watch`" }),
          })
          .openapi("SpectatorAdmission"),
      ),
    },
    400: { description: "Code ou pseudo invalide", content: errorContent },
    404: { description: "`ROOM_NOT_FOUND`", content: errorContent },
    409: {
      description:
        "`NOT_WATCHABLE` (la salle n'est pas en mode Public vote) ou `SPECTATORS_FULL` (plus de place)",
      content: errorContent,
    },
    429: { description: "`TOO_MANY_REQUESTS`", content: errorContent },
  },
});

export const createRoomRoute = createRoute({
  method: "post",
  path: "/rooms/create",
  security: [{}, ...sessionSecurity],
  request: { body: playerBody },
  responses: {
    201: {
      description: "Salle créée, le créateur en est l'hôte",
      content: { "application/json": { schema: admissionSchema } },
    },
    400: {
      description: "Pseudo ou couleur invalide, ou pseudo absent pour un invité",
      content: errorContent,
    },
    409: {
      description: "`NICKNAME_RESERVED` : un invité a choisi le pseudo d'un compte",
      content: errorContent,
    },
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
  security: [{}, ...sessionSecurity],
  request: { params: codeParams, body: playerBody },
  responses: {
    201: {
      description: "Salle rejointe",
      content: { "application/json": { schema: admissionSchema } },
    },
    400: {
      description: "Code, pseudo ou couleur invalide, ou pseudo absent pour un invité",
      content: errorContent,
    },
    404: { description: "`ROOM_NOT_FOUND`", content: errorContent },
    409: {
      description:
        "`GAME_STARTED`, `ROOM_FULL`, `NICKNAME_TAKEN`, `NICKNAME_RESERVED` (un invité a choisi le pseudo d'un compte), `COLOR_TAKEN` ou `ALREADY_IN_ROOM` (le compte est déjà dans la salle)",
      content: errorContent,
    },
    429: { description: "`TOO_MANY_REQUESTS`", content: errorContent },
  },
});
