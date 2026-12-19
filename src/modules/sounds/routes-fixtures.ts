import type { AudioProcessor } from "../../infra/audio";
import { createMemoryStorage } from "../../infra/storage";
import { testAccounts } from "../../testing/account-fixtures";
import { ADMIN_KEY, type AdminSetup, keyHeaders } from "../admin/admin-fixtures";
import { createMemoryAuditRepository } from "../audit/memory-repository";
import { createAuditLog } from "../audit/service";
import { createMemorySoundRepository } from "./memory-repository";
import { createSoundRoutes } from "./routes";
import { createSoundService } from "./service";

export const KEY = ADMIN_KEY;
export const auth = keyHeaders;

const beep = Float32Array.from({ length: 16_000 }, (_, i) =>
  i >= 1600 && i < 6400 ? 0.5 * Math.sin((2 * Math.PI * 440 * i) / 16_000) : 0,
);

export function routes(
  probe: AudioProcessor["probe"] = async () => ({ format: "wav", durationMs: 1000 }),
  setup?: Pick<AdminSetup, "auth" | "audit">,
  repository = createMemorySoundRepository(),
) {
  const service = createSoundService({
    repository,
    storage: createMemoryStorage(),
    audio: {
      probe,
      decodeToPcm: async () => beep,
      transcodeForPlayback: async () => new ArrayBuffer(3),
    },
  });
  return createSoundRoutes({
    service,
    auth: setup?.auth ?? { adminApiKey: () => KEY, accounts: testAccounts().service },
    audit: setup?.audit ?? createAuditLog(createMemoryAuditRepository()),
  });
}

export function form(fields: Record<string, string | Blob>) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.append(key, value);
  return body;
}

const wav = new Blob(["RIFF"], { type: "audio/wav" });

export type Sound = {
  id: string;
  name: string;
  aliases: string[];
  category: string | null;
  active: boolean;
};

export async function addSound(router = routes(), fields: Record<string, string | Blob> = {}) {
  const res = await router.request("/admin/sounds", {
    method: "POST",
    headers: auth,
    body: form({ file: wav, name: "Chat", ...fields }),
  });
  return { res, router };
}

export function patch(router: ReturnType<typeof routes>, id: string, body: unknown) {
  return router.request(`/admin/sounds/${id}`, {
    method: "PATCH",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
