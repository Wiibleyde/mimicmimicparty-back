import { bodyLimit } from "hono/body-limit";
import { errorBody } from "../../http/errors";
import { pageBody } from "../../http/pagination";
import { sendRanged } from "../../http/range";
import { createRouter } from "../../http/router";
import { limits } from "../../lib/limits";
import { type AdminAuthOptions, adminActor, adminAuth } from "../admin/admin-auth";
import { adminAuthOptions } from "../admin/auth-options";
import { type AuditLog, auditLog } from "../audit/service";
import { featuresRoute, regenerateFeaturesRoute } from "./features-route-definitions";
import {
  addSoundRoute,
  listSoundsRoute,
  playbackRoute,
  updateSoundRoute,
} from "./route-definitions";
import { aliasesSchema, parseAliases } from "./schemas";
import { type SoundService, soundService } from "./service";
import type { AddSoundError, SoundView } from "./types";

const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

const LIBRARY_PLAYBACK_CACHE = "public, max-age=31536000, immutable";
const PERSONAL_PLAYBACK_CACHE = "private, max-age=300";

const soundNotFound = errorBody("SOUND_NOT_FOUND", "Aucun son ne correspond à cet id");

export const addSoundErrors = {
  FILE_TOO_LARGE: { status: 413, message: "Le fichier dépasse 5 Mio" },
  UNSUPPORTED_FORMAT: { status: 415, message: "Formats acceptés : MP3, WAV, OGG, FLAC" },
  INVALID_AUDIO: { status: 422, message: "Le fichier audio est illisible" },
  SOUND_TOO_LONG: { status: 422, message: "Le son dépasse 15 s" },
  SILENT_SOUND: { status: 422, message: "Le son est muet" },
  NO_ONSET: { status: 422, message: "Aucune note détectée dans le son" },
  NAME_TAKEN: { status: 409, message: "Un son porte déjà ce nom" },
  SERVER_BUSY: { status: 503, message: "Serveur occupé, réessaie dans un instant" },
} as const satisfies Record<AddSoundError, { status: number; message: string }>;

export const soundBodyLimit = bodyLimit({
  maxSize: limits.soundMaxBytes + MULTIPART_OVERHEAD_BYTES,
  onError: (c) => c.json(errorBody("FILE_TOO_LARGE", addSoundErrors.FILE_TOO_LARGE.message), 413),
});

function toBody({ createdAt, updatedAt, ...sound }: SoundView) {
  return { ...sound, createdAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString() };
}

const soundTarget = (id: string) => ({ type: "sound", id });

export function createSoundRoutes({
  service,
  auth,
  audit,
}: {
  service: SoundService;
  auth: AdminAuthOptions;
  audit: AuditLog;
}) {
  const router = createRouter();
  router.openAPIRegistry.registerComponent("securitySchemes", "adminApiKey", {
    type: "http",
    scheme: "bearer",
    description: "Valeur de `ADMIN_API_KEY`",
  });
  router.use("/admin/sounds/*", ...adminAuth("sounds", auth));
  router.post("/admin/sounds", soundBodyLimit);

  return router
    .openapi(addSoundRoute, async (c) => {
      const form = c.req.valid("form");
      const parsedAliases = aliasesSchema.safeParse(parseAliases(form.aliases));
      if (!parsedAliases.success) {
        return c.json(
          errorBody(
            "INVALID_REQUEST",
            `aliases: ${limits.soundAliasesMax} alias de ${limits.soundNameMaxLength} caractères maximum`,
          ),
          400,
        );
      }
      const result = await service.add({
        file: form.file,
        name: form.name,
        aliases: parsedAliases.data,
        category: form.category || null,
      });
      if (!result.ok) {
        const { status, message } = addSoundErrors[result.code];
        return c.json(errorBody(result.code, message), status);
      }
      await audit.record(adminActor(c), "sound.create", soundTarget(result.sound.id), {
        name: result.sound.name,
      });
      return c.json(toBody(result.sound), 201);
    })
    .openapi(listSoundsRoute, async (c) => {
      const { page, pageSize, ...filters } = c.req.valid("query");
      const [sounds, categories] = await Promise.all([
        service.list(filters, { page, pageSize }),
        service.categories(),
      ]);
      return c.json({ ...pageBody(sounds, { page, pageSize }, toBody), categories }, 200);
    })
    .openapi(featuresRoute, async (c) => {
      const { id } = c.req.valid("param");
      const features = (await service.referenceFeatures([id])).get(id);
      if (!features) return c.json(soundNotFound, 404);
      return c.json({ features }, 200);
    })
    .openapi(regenerateFeaturesRoute, async (c) => {
      const { id } = c.req.valid("param");
      const result = await service.regenerateFeatures(id);
      if (result.ok) {
        await audit.record(adminActor(c), "sound.regenerate_features", soundTarget(id), {});
        return c.json(toBody(result.sound), 200);
      }
      if (result.code === "SOUND_NOT_FOUND") return c.json(soundNotFound, 404);
      const { status, message } = addSoundErrors[result.code];
      return c.json(errorBody(result.code, message), status);
    })
    .openapi(updateSoundRoute, async (c) => {
      const { category: newCategory, ...patch } = c.req.valid("json");
      const { id } = c.req.valid("param");
      const changes = {
        ...patch,
        ...(newCategory !== undefined && { category: newCategory || null }),
      };
      const result = await service.update(id, changes);
      if (result.ok) {
        await audit.record(adminActor(c), "sound.update", soundTarget(id), changes);
        return c.json(toBody(result.sound), 200);
      }
      if (result.code === "NAME_TAKEN") {
        return c.json(errorBody(result.code, addSoundErrors.NAME_TAKEN.message), 409);
      }
      return c.json(soundNotFound, 404);
    })
    .openapi(playbackRoute, async (c) => {
      const { id } = c.req.valid("param");
      const [file, ownerId] = await Promise.all([service.playback(id), service.ownerId(id)]);
      if (!file) return c.json(soundNotFound, 404);
      // Un MP3 de lecture fait au plus environ 250 Ko : il est lu en entier en mémoire.
      return sendRanged(c, file, c.req.valid("header").range, {
        "Content-Type": "audio/mpeg",
        "Cache-Control": ownerId === null ? LIBRARY_PLAYBACK_CACHE : PERSONAL_PLAYBACK_CACHE,
      });
    });
}

export const soundRoutes = createSoundRoutes({
  service: soundService,
  auth: adminAuthOptions,
  audit: auditLog,
});
