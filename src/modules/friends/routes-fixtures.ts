import { sessionCookie, testAccounts } from "../../testing/account-fixtures";
import { createFriendEvents } from "./events";
import { createMemoryFriendRepository } from "./memory-repository";
import { createPresence } from "./presence";
import { createFriendRoutes } from "./routes";
import { createFriendService } from "./service";

export async function friendsSetup() {
  const { repository: accounts, service: accountService } = testAccounts();
  const presence = createPresence();
  const events = createFriendEvents();
  const changes: string[][] = [];
  events.onFriendsChanged((ids) => changes.push([...ids]));
  const friends = createFriendService({
    repository: createMemoryFriendRepository(),
    accounts,
    presence,
    events,
  });
  const router = createFriendRoutes({ friends, accounts: accountService });

  async function player(pseudo: string) {
    const result = await accountService.register({
      email: `${pseudo.toLowerCase()}@example.com`,
      password: "motdepasse",
      pseudo,
    });
    if (!result.ok) throw new Error(result.code);
    const headers = sessionCookie(result.token);
    const call = async (
      method: string,
      path: string,
      body?: unknown,
      bindings?: object,
    ): Promise<Response> =>
      router.request(
        path,
        {
          method,
          headers: { ...headers, "Content-Type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        },
        bindings,
      );
    return { id: result.account.id, call };
  }

  return { router, friends, presence, changes, player };
}

export type Caller = { call(method: string, path: string, body?: unknown): Promise<Response> };

export async function friendsOf(caller: Caller) {
  return (await (await caller.call("GET", "/friends")).json()) as {
    friends: { userId: string; pseudo: string; avatarUrl: string | null; online: boolean }[];
    incoming: { userId: string }[];
    outgoing: { userId: string }[];
    blocked: { userId: string }[];
  };
}
