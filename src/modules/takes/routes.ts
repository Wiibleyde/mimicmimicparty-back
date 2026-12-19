import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { bearerToken } from "../../http/bearer-token";
import { errorBody } from "../../http/errors";
import { rateLimit } from "../../http/middlewares/rate-limit";
import { sendRanged } from "../../http/range";
import { createRouter } from "../../http/router";
import { limits } from "../../lib/limits";
import { TAKE_FILE, takeRoute, uploadTakeRoute } from "./route-definitions";
import { type TakeService, takeService } from "./service";
import type { UploadTakeError } from "./types";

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
  ACCOUNT_MUTED: {
    status: 403,
    message: "Ton compte est rendu muet : ta prise n'est pas partagée",
  },
} as const satisfies Record<UploadTakeError, { status: number; message: string }>;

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
