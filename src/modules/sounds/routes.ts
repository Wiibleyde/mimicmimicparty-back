import { createHash, timingSafeEqual } from "node:crypto";
import { createRoute, z } from "@hono/zod-openapi";
import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createRouter } from "../../http/router";
import { env } from "../../lib/env";
import { errorBody, errorResponseSchema, notFoundHandler } from "../../lib/errors";
import { limits } from "../../lib/limits";
import { type AddSoundError, type SoundService, type SoundView, soundService } from "./service";

export const SOUND_NAME_MAX_LENGTH = 60;
export const SOUND_ALIASES_MAX = 10;
export const SOUND_CATEGORY_MAX_LENGTH = 40;
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

const soundSchema = z
  .object({
    id: z.uuid(),
    name: z.string().openapi({ example: "Chat" }),
    aliases: z.array(z.string()).openapi({ example: ["miaou"] }),
    category: z.string().nullable().openapi({ example: "animaux" }),
    durationMs: z.number().int(),
    featuresVersion: z.number().int(),
    active: z.boolean().openapi({ description: "`false` : retiré du tirage" }),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    playbackUrl: z.string().openapi({ description: "URL signée de `playback.mp3`, valable 1 h" }),
  })
  .openapi("Sound");

const name = z.string().trim().min(1).max(SOUND_NAME_MAX_LENGTH);
const category = z.string().trim().max(SOUND_CATEGORY_MAX_LENGTH);
const aliases = z.array(z.string().trim().min(1).max(SOUND_NAME_MAX_LENGTH)).max(SOUND_ALIASES_MAX);

const errorContent = { "application/json": { schema: errorResponseSchema } };
const soundContent = { "application/json": { schema: soundSchema } };
const authResponses = {
  401: { description: "`UNAUTHORIZED` : clé admin absente ou fausse", content: errorContent },
  404: { description: "`NOT_FOUND` : `ADMIN_API_KEY` n'est pas configurée", content: errorContent },
} as const;
const security = [{ adminApiKey: [] }];

const addSoundRoute = createRoute({
  method: "post",
  path: "/admin/sounds",
  security,
  request: {
    body: {
      required: true,
      content: {
        "multipart/form-data": {
          schema: z.object({
            file: z.file().openapi({
              type: "string",
              format: "binary",
              description: "MP3, WAV, OGG ou FLAC, 15 s et 5 Mio maximum",
            }),
            name,
            aliases: z
              .string()
              .optional()
              .openapi({ description: "Séparés par des virgules", example: "miaou,matou" }),
            category: category.optional(),
          }),
        },
      },
    },
  },
  responses: {
    201: { description: "Son ajouté, features calculées", content: soundContent },
    400: { description: "`INVALID_REQUEST`", content: errorContent },
    ...authResponses,
    413: { description: "`FILE_TOO_LARGE` : plus de 5 Mio", content: errorContent },
    415: {
      description: "`UNSUPPORTED_FORMAT` : ni MP3, ni WAV, ni OGG, ni FLAC",
      content: errorContent,
    },
    422: {
      description: "`INVALID_AUDIO` (illisible), `SOUND_TOO_LONG` (plus de 15 s) ou `SILENT_SOUND`",
      content: errorContent,
    },
  },
});

const listSoundsRoute = createRoute({
  method: "get",
  path: "/admin/sounds",
  security,
  responses: {
    200: {
      description: "Tous les sons, actifs ou non, du plus récent au plus ancien",
      content: { "application/json": { schema: z.object({ sounds: z.array(soundSchema) }) } },
    },
    ...authResponses,
  },
});

const updateSoundRoute = createRoute({
  method: "patch",
  path: "/admin/sounds/{id}",
  security,
  request: {
    params: z.object({ id: z.uuid() }),
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({
            name: name.optional(),
            aliases: aliases.optional(),
            category: category.nullable().optional(),
            active: z.boolean().optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: { description: "Son modifié", content: soundContent },
    400: { description: "`INVALID_REQUEST`", content: errorContent },
    ...authResponses,
    404: {
      description: "`SOUND_NOT_FOUND`, ou `NOT_FOUND` si `ADMIN_API_KEY` n'est pas configurée",
      content: errorContent,
    },
  },
});

const addErrors = {
  FILE_TOO_LARGE: { status: 413, message: "Le fichier dépasse 5 Mio" },
  UNSUPPORTED_FORMAT: { status: 415, message: "Formats acceptés : MP3, WAV, OGG, FLAC" },
  INVALID_AUDIO: { status: 422, message: "Le fichier audio est illisible" },
  SOUND_TOO_LONG: { status: 422, message: "Le son dépasse 15 s" },
  SILENT_SOUND: { status: 422, message: "Le son est muet" },
} as const satisfies Record<AddSoundError, { status: number; message: string }>;

function toBody({ createdAt, updatedAt, ...sound }: SoundView) {
  return { ...sound, createdAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString() };
}

export function parseAliases(value: string | undefined): string[] {
  const list = (value ?? "").split(",").map((alias) => alias.trim());
  return [...new Set(list.filter(Boolean))];
}

const digest = (value: string) => createHash("sha256").update(value).digest();

export function adminAuth(adminApiKey: () => string | undefined): MiddlewareHandler {
  return async (c, next) => {
    const key = adminApiKey();
    if (!key) return notFoundHandler(c);
    const header = c.req.header("Authorization") ?? "";
    if (!timingSafeEqual(digest(header), digest(`Bearer ${key}`))) {
      return c.json(errorBody("UNAUTHORIZED", "Clé admin absente ou invalide"), 401);
    }
    await next();
  };
}

export function createSoundRoutes({
  service,
  adminApiKey,
}: {
  service: SoundService;
  adminApiKey: () => string | undefined;
}) {
  const router = createRouter();
  router.openAPIRegistry.registerComponent("securitySchemes", "adminApiKey", {
    type: "http",
    scheme: "bearer",
    description: "Valeur de `ADMIN_API_KEY`",
  });
  router.use("/admin/*", adminAuth(adminApiKey));
  router.post(
    "/admin/sounds",
    bodyLimit({
      maxSize: limits.soundMaxBytes + MULTIPART_OVERHEAD_BYTES,
      onError: (c) => c.json(errorBody("FILE_TOO_LARGE", addErrors.FILE_TOO_LARGE.message), 413),
    }),
  );

  return router
    .openapi(addSoundRoute, async (c) => {
      const form = c.req.valid("form");
      const parsedAliases = aliases.safeParse(parseAliases(form.aliases));
      if (!parsedAliases.success) {
        return c.json(
          errorBody("INVALID_REQUEST", "aliases: 10 alias de 60 caractères maximum"),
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
        const { status, message } = addErrors[result.code];
        return c.json(errorBody(result.code, message), status);
      }
      return c.json(toBody(result.sound), 201);
    })
    .openapi(listSoundsRoute, async (c) => {
      const sounds = await service.list();
      return c.json({ sounds: sounds.map(toBody) }, 200);
    })
    .openapi(updateSoundRoute, async (c) => {
      const { category: newCategory, ...patch } = c.req.valid("json");
      const sound = await service.update(c.req.valid("param").id, {
        ...patch,
        ...(newCategory !== undefined && { category: newCategory || null }),
      });
      if (!sound)
        return c.json(errorBody("SOUND_NOT_FOUND", "Aucun son ne correspond à cet id"), 404);
      return c.json(toBody(sound), 200);
    });
}

export const soundRoutes = createSoundRoutes({
  service: soundService,
  adminApiKey: () => env.adminApiKey,
});
