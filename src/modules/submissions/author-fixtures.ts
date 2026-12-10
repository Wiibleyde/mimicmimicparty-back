import type { AudioProcessor } from "../../infra/audio";
import { createMemoryStorage } from "../../infra/storage";
import { fromAddress } from "../../testing/client-address";
import { adminSetup } from "../admin/admin-fixtures";
import { createMemorySoundRepository } from "../sounds/memory-repository";
import { form } from "../sounds/routes-fixtures";
import { createSoundService } from "../sounds/service";
import { fakeAudio } from "../sounds/service-fixtures";
import { createAuthorSubmissionRoutes } from "./author-routes";
import { createAuthorSubmissionService } from "./author-service";
import { createSubmissionEvents } from "./events";
import { createMemorySubmissionRepository } from "./memory-repository";
import { createSubmissionRoutes } from "./routes";
import { createSubmissionService } from "./service";

export async function authorSetup(audio: AudioProcessor = fakeAudio()) {
  const admin = await adminSetup();
  const files = createMemoryStorage();
  const repository = createMemorySubmissionRepository();
  const sounds = createSoundService({
    repository: createMemorySoundRepository(),
    storage: files,
    audio,
  });
  const mutedIds = new Set<string>();
  const service = createAuthorSubmissionService({
    repository,
    files,
    audio,
    sounds,
    isMuted: async (userId) => mutedIds.has(userId),
  });
  const router = createAuthorSubmissionRoutes({
    submissions: service,
    accounts: admin.accounts.service,
  });
  const adminRouter = createSubmissionRoutes({
    submissions: createSubmissionService({
      repository,
      files,
      sounds,
      audit: admin.audit,
      events: createSubmissionEvents(),
    }),
    auth: admin.auth,
  });

  function submit(
    fields: Record<string, string | Blob> = {},
    headers: Record<string, string> = admin.player.headers,
    address = "10.0.0.1",
  ) {
    return router.request(
      "/submissions",
      {
        method: "POST",
        headers,
        body: form({ file: new Blob([crypto.randomUUID()]), name: "Chat", ...fields }),
      },
      fromAddress(address),
    );
  }

  return { ...admin, router, adminRouter, files, repository, sounds, mutedIds, submit };
}
