import { createRoute, z } from "@hono/zod-openapi";
import { binarySchema, errorContent, rangeHeaders, roomCodeSchema } from "../../http/openapi";
import { TAKE_CONTENT_TYPES } from "./formats";

export const TAKE_FILE = /^([0-9a-f-]{36})\.mp3$/i;

const binary = { schema: binarySchema };

export const uploadTakeRoute = createRoute({
  method: "post",
  path: "/rooms/{code}/rounds/{roundId}/take",
  security: [{ sessionToken: [] }],
  request: {
    params: z.object({ code: roomCodeSchema, roundId: z.uuid() }),
    body: {
      required: true,
      description: "Enregistrement brut de la prise, 512 Kio maximum, coupé à 16 s",
      content: Object.fromEntries(TAKE_CONTENT_TYPES.map((type) => [type, binary])),
    },
  },
  responses: {
    201: {
      description:
        "Prise convertie en MP3 et gardée jusqu'à la fin du round (de la partie pour les meilleures)",
      content: {
        "application/json": {
          schema: z.object({
            url: z.string().openapi({
              description: "Chemin du MP3 sur cette API",
              example:
                "/rooms/12345/rounds/0b7e2429-9b5b-4844-83a1-ec353260dce0/takes/5f0c6d1e-6a3b-4c1f-9e2a-1f2d3c4b5a69.mp3",
            }),
          }),
        },
      },
    },
    400: { description: "`INVALID_REQUEST` : code ou id invalide", content: errorContent },
    401: {
      description: "`INVALID_SESSION` : `sessionToken` absent ou invalide",
      content: errorContent,
    },
    403: {
      description:
        "`ACCOUNT_MUTED` : le compte du joueur est rendu muet, sa prise n'est pas partagée",
      content: errorContent,
    },
    404: { description: "`ROOM_NOT_FOUND` ou `ROUND_NOT_FOUND`", content: errorContent },
    409: {
      description:
        "`INVALID_PHASE` (hors phase `imitating`) ou `TAKE_ALREADY_UPLOADED` (une prise par joueur et par round)",
      content: errorContent,
    },
    413: { description: "`TAKE_TOO_LARGE` : plus de 512 Kio", content: errorContent },
    415: {
      description: "`UNSUPPORTED_FORMAT` : ni audio/webm, ni audio/ogg, ni audio/mp4",
      content: errorContent,
    },
    422: { description: "`INVALID_AUDIO` : illisible ou vide", content: errorContent },
    429: { description: "`TOO_MANY_REQUESTS`", content: errorContent },
    503: {
      description: "`SERVER_BUSY` : trop de conversions en cours, réessayer",
      content: errorContent,
    },
  },
});

export const takeRoute = createRoute({
  method: "get",
  path: "/rooms/{code}/rounds/{roundId}/takes/{file}",
  request: {
    params: z.object({
      code: roomCodeSchema,
      roundId: z.uuid(),
      file: z.string().regex(TAKE_FILE).openapi({
        description: "`<playerId>.mp3`",
        example: "5f0c6d1e-6a3b-4c1f-9e2a-1f2d3c4b5a69.mp3",
      }),
    }),
    headers: rangeHeaders,
  },
  responses: {
    200: { description: "MP3 de la prise (mono)", content: { "audio/mpeg": binary } },
    206: { description: "Plage demandée par `Range`", content: { "audio/mpeg": binary } },
    400: { description: "`INVALID_REQUEST`", content: errorContent },
    404: {
      description:
        "`TAKE_NOT_FOUND` : pas de prise, joueur pas encore révélé, ou round terminé sans que la prise soit conservée pour le replay",
      content: errorContent,
    },
    416: { description: "Plage hors du fichier" },
  },
});
