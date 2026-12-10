import type { AudioProcessor } from "../../infra/audio";
import { createMemoryStorage, type Storage } from "../../infra/storage";
import { fromAddress } from "../../testing/client-address";
import { adminSetup } from "../admin/admin-fixtures";
import { form } from "../sounds/routes-fixtures";
import { fakeAudio } from "../sounds/service-fixtures";
import { createAuthorSubmissionRoutes } from "./author-routes";
import { createAuthorSubmissionService } from "./author-service";
import { createSubmissionEvents } from "./events";
import { createMemorySubmissionRepository } from "./memory-repository";
import { createSubmissionRoutes } from "./routes";
import { createSubmissionService } from "./service";

const wav = new Blob(["RIFF"], { type: "audio/wav" });

export async function authorSetup({
  audio = fakeAudio(),
  files = createMemoryStorage(),
  repository = createMemorySubmissionRepository(),
}: {
  audio?: AudioProcessor;
  files?: Storage;
  repository?: ReturnType<typeof createMemorySubmissionRepository>;
} = {}) {
  const admin = await adminSetup();
  const service = createAuthorSubmissionService({ repository, files, audio });
  const router = createAuthorSubmissionRoutes({
    submissions: service,
    accounts: admin.accounts.service,
  });
  const adminRouter = createSubmissionRoutes({
    submissions: createSubmissionService({
      repository,
      files,
      sounds: { add: async () => ({ ok: false, code: "NAME_TAKEN" }) },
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
      { method: "POST", headers, body: form({ file: wav, name: "Chat", ...fields }) },
      fromAddress(address),
    );
  }

  return { ...admin, router, adminRouter, files, repository, submit };
}
