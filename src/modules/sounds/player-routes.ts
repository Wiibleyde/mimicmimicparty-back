import { errorBody } from "../../http/errors";
import { rateLimit } from "../../http/middlewares/rate-limit";
import { pageBody } from "../../http/pagination";
import { createRouter } from "../../http/router";
import { limits } from "../../lib/limits";
import { accountRateKey, currentAccount, loadAccount, requireAccount } from "../auth/middleware";
import { type AccountService, accountService } from "../auth/service";
import {
  type PersonalSound,
  type PersonalSoundService,
  personalSoundService,
} from "./personal-service";
import {
  deletePersonalSoundRoute,
  librarySoundsRoute,
  personalSoundsRoute,
  uploadPersonalSoundRoute,
} from "./player-route-definitions";
import { addSoundErrors, soundBodyLimit } from "./routes";
import { type SoundService, soundService } from "./service";
import type { DeleteOwnedSoundError, OwnedSoundError, SoundView } from "./types";

const { NAME_TAKEN: _, ...fileErrors } = addSoundErrors;

const uploadErrors = {
  ...fileErrors,
  ACCOUNT_MUTED: {
    status: 403,
    message: "Ton compte est rendu muet : tu ne peux pas envoyer de son",
  },
  TOO_MANY_SOUNDS: {
    status: 409,
    message: `Tu as déjà ${limits.personalSoundsMax} sons personnels, supprimes-en avant d'en ajouter`,
  },
} as const satisfies Record<OwnedSoundError, { status: number; message: string }>;

const deleteErrors = {
  SOUND_NOT_FOUND: { status: 404, message: "Aucun son personnel ne correspond à cet id" },
  SOUND_REPORTED: {
    status: 409,
    message: "Ce son a été signalé : tu pourras le supprimer une fois le signalement traité",
  },
} as const satisfies Record<DeleteOwnedSoundError, { status: number; message: string }>;

const toLibraryBody = ({ id, name, category, durationMs, playbackUrl }: SoundView) => ({
  id,
  name,
  category,
  durationMs,
  playbackUrl,
});

const toPersonalBody = ({ createdAt, ...sound }: PersonalSound) => ({
  ...sound,
  createdAt: createdAt.toISOString(),
});

export function createPlayerSoundRoutes({
  sounds,
  personal,
  accounts,
}: {
  sounds: Pick<SoundService, "list" | "categories">;
  personal: PersonalSoundService;
  accounts: Pick<AccountService, "authenticate">;
}) {
  const router = createRouter();
  const session = [loadAccount(accounts), requireAccount] as const;
  router.get("/sounds", ...session);
  router.use("/me/sounds/*", ...session);
  router.post("/me/sounds", rateLimit(limits.personalSoundRate, accountRateKey), soundBodyLimit);

  return router
    .openapi(librarySoundsRoute, async (c) => {
      const { page, pageSize, ...filters } = c.req.valid("query");
      const [list, categories] = await Promise.all([
        sounds.list({ ...filters, active: true }, { page, pageSize }),
        sounds.categories(),
      ]);
      return c.json({ ...pageBody(list, { page, pageSize }, toLibraryBody), categories }, 200);
    })
    .openapi(uploadPersonalSoundRoute, async (c) => {
      const { file, name } = c.req.valid("form");
      const result = await personal.upload(currentAccount(c).id, { file, name });
      if (!result.ok) {
        const { status, message } = uploadErrors[result.code];
        return c.json(errorBody(result.code, message), status);
      }
      return c.json(toPersonalBody(result.sound), 201);
    })
    .openapi(personalSoundsRoute, async (c) => {
      const list = await personal.list(currentAccount(c).id);
      return c.json({ sounds: list.map(toPersonalBody) }, 200);
    })
    .openapi(deletePersonalSoundRoute, async (c) => {
      const result = await personal.remove(currentAccount(c).id, c.req.valid("param").id);
      if (result.ok) return c.body(null, 204);
      const { status, message } = deleteErrors[result.code];
      return c.json(errorBody(result.code, message), status);
    });
}

export const playerSoundRoutes = createPlayerSoundRoutes({
  sounds: soundService,
  personal: personalSoundService,
  accounts: accountService,
});
