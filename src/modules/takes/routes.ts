import { createRoute, z } from "@hono/zod-openapi";
import type { Context, MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { rateLimit } from "../../http/middlewares/rate-limit";
import { sendRanged } from "../../http/range";
import { createRouter } from "../../http/router";
import { errorBody, errorResponseSchema } from "../../lib/errors";
import { limits } from "../../lib/limits";
import { TAKE_CONTENT_TYPES, type TakeService, takeService, type UploadTakeError } from "./service";

const binary = { schema: z.string().openapi({ type: "string", format: "binary" }) };
const errorContent = { "application/json": { schema: errorResponseSchema } };
const code = z
  .string()
  .regex(/^\d{5}$/)
  .openapi({ example: "12345" });
const TAKE_FILE = /^([0-9a-f-]{36})\.mp3$/i;

const uploadTakeRoute = createRoute({
  method: "post",
  path: "/rooms/{code}/rounds/{roundId}/take",
  security: [{ sessionToken: [] }],
  request: {
    params: z.object({ code, roundId: z.uuid() }),
    body: {
      required: true,
      description: "Enregistrement brut de la prise, 512 Kio maximum, coupé à 16 s",
      content: Object.fromEntries(TAKE_CONTENT_TYPES.map((type) => [type, binary])),
    },
  },
  responses: {
    201: {
      description: "Prise convertie en MP3 et gardée jusqu'à la fin du round",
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

const takeRoute = createRoute({
  method: "get",
  path: "/rooms/{code}/rounds/{roundId}/takes/{file}",
  request: {
    params: z.object({
      code,
      roundId: z.uuid(),
      file: z.string().regex(TAKE_FILE).openapi({
        description: "`<playerId>.mp3`",
        example: "5f0c6d1e-6a3b-4c1f-9e2a-1f2d3c4b5a69.mp3",
      }),
    }),
    headers: z.object({
      range: z
        .string()
        .optional()
        .openapi({ description: "Une seule plage", example: "bytes=0-1023" }),
    }),
  },
  responses: {
    200: { description: "MP3 de la prise (mono)", content: { "audio/mpeg": binary } },
    206: { description: "Plage demandée par `Range`", content: { "audio/mpeg": binary } },
    400: { description: "`INVALID_REQUEST`", content: errorContent },
    404: {
      description:
        "`TAKE_NOT_FOUND` : pas de prise, hors phase `reveal` ou joueur pas encore révélé",
      content: errorContent,
    },
    416: { description: "Plage hors du fichier" },
  },
});

const uploadErrors = {
  ROOM_NOT_FOUND: { status: 404, message: "Aucune salle ne correspond à ce code" },
  ROUND_NOT_FOUND: { status: 404, message: "Aucun round en cours avec cet id" },
  INVALID_SESSION: { status: 401, message: "Session absente ou invalide" },
  INVALID_PHASE: { status: 409, message: "Le round n'est pas en phase d'imitation" },
  TAKE_ALREADY_UPLOADED: { status: 409, message: "Prise déjà envoyée pour ce round" },
  UNSUPPORTED_FORMAT: {
    status: 415,
    message: "Formats acceptés : audio/webm, audio/ogg, audio/mp4",
  },
  INVALID_AUDIO: { status: 422, message: "Le fichier audio est illisible" },
  SERVER_BUSY: { status: 503, message: "Serveur occupé, réessaie dans un instant" },
} as const satisfies Record<UploadTakeError, { status: number; message: string }>;

const bearerToken = (c: Context) =>
  /^bearer\s+(.+)$/i.exec(c.req.header("Authorization") ?? "")?.[1] ?? "";

export function createTakeRoutes(service: TakeService) {
  const router = createRouter();
  router.openAPIRegistry.registerComponent("securitySchemes", "sessionToken", {
    type: "http",
    scheme: "bearer",
    description: "`sessionToken` reçu à la création ou à la jonction de la salle",
  });
  // Contrôles avant bodyLimit : un corps envoyé en chunked n'est pas lu sans session valide.
  const precheck: MiddlewareHandler = async (c, next) => {
    const checked = service.check({
      code: c.req.param("code") ?? "",
      roundId: c.req.param("roundId") ?? "",
      sessionToken: bearerToken(c),
    });
    if (checked.ok) return next();
    const { status, message } = uploadErrors[checked.code];
    return c.json(errorBody(checked.code, message), status);
  };
  router.post(
    "/rooms/:code/rounds/:roundId/take",
    rateLimit(limits.takeUploadRate),
    precheck,
    bodyLimit({
      maxSize: limits.takeAudioMaxBytes,
      onError: (c) => c.json(errorBody("TAKE_TOO_LARGE", "La prise dépasse 512 Kio"), 413),
    }),
  );

  return router
    .openapi(uploadTakeRoute, async (c) => {
      const { code, roundId } = c.req.valid("param");
      const result = await service.upload({
        code,
        roundId,
        sessionToken: bearerToken(c),
        contentType: c.req.header("Content-Type"),
        read: () => c.req.arrayBuffer(),
      });
      if (!result.ok) {
        const { status, message } = uploadErrors[result.code];
        return c.json(errorBody(result.code, message), status);
      }
      return c.json({ url: result.url }, 201);
    })
    .openapi(takeRoute, async (c) => {
      const { code, roundId, file } = c.req.valid("param");
      const playerId = TAKE_FILE.exec(file)?.[1] ?? "";
      const mp3 = service.playable(code, roundId, playerId);
      if (!mp3) {
        return c.json(errorBody("TAKE_NOT_FOUND", "Aucune prise pour ce joueur et ce round"), 404);
      }
      return sendRanged(c, new Blob([mp3]), c.req.valid("header").range, {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
      });
    });
}

export const takeRoutes = createTakeRoutes(takeService);
