import { FfmpegError } from "../../infra/ffmpeg";
import type { ImageProcessor } from "../../infra/image";
import { createMemoryStorage } from "../../infra/storage";
import { sessionCookie, testAccounts } from "../../testing/account-fixtures";
import { createProfileRoutes } from "./routes";
import { createProfileService } from "./service";

export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

export function fakeImages(overrides: Partial<ImageProcessor> = {}): ImageProcessor {
  return {
    dimensions: async () => ({ width: 512, height: 512 }),
    toSquareWebp: async () => new TextEncoder().encode("RIFF....WEBP").buffer as ArrayBuffer,
    ...overrides,
  };
}

export const brokenImages = fakeImages({
  toSquareWebp: async () => {
    throw new FfmpegError("ffmpeg exited with 1");
  },
});

export async function profileSetup(images = fakeImages()) {
  const { repository, service: accounts } = testAccounts();
  const storage = createMemoryStorage();
  const profile = createProfileService({ repository, storage, images });
  const router = createProfileRoutes({ profile, accounts });
  const registered = await accounts.register({
    email: "alice@example.com",
    password: "motdepasse",
    pseudo: "Alice",
  });
  if (!registered.ok) throw new Error(registered.code);
  await accounts.register({ email: "bob@example.com", password: "motdepasse", pseudo: "Bob" });
  return {
    router,
    storage,
    repository,
    account: registered.account,
    headers: sessionCookie(registered.token),
  };
}
