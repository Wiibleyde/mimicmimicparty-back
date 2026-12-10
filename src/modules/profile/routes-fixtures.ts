import { createMemoryStorage } from "../../infra/storage";
import { sessionCookie, testAccounts } from "../../testing/account-fixtures";
import { fakeImages } from "../../testing/image-fixtures";
import { createProfileRoutes } from "./routes";
import { createProfileService } from "./service";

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
