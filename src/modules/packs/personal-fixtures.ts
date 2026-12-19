import { createRouter } from "../../http/router";
import { sessionCookie, testAccounts } from "../../testing/account-fixtures";
import { createMemoryFriendRepository } from "../friends/memory-repository";
import { createMemoryPackRepository } from "./memory-repository";
import { createPersonalPackRoutes } from "./personal-routes";
import { createPersonalPackService } from "./personal-service";
import { createPackShareRoutes } from "./share-routes";
import { createPackShareService } from "./share-service";

export const LIBRARY_SOUND = "00000000-0000-4000-8000-0000000000a1";

export type Player = {
  id: string;
  call(method: string, path: string, body?: unknown): Promise<Response>;
};

export function personalPacksSetup() {
  const { service: accounts } = testAccounts();
  const sounds = new Map<string, { active: boolean; ownerId?: string | null }>([
    [LIBRARY_SOUND, { active: true }],
  ]);
  const pseudos = new Map<string, string>();
  const repository = createMemoryPackRepository(sounds, (id) => pseudos.get(id) ?? id);
  const friendships = new Set<string>();
  const friendRepository = createMemoryFriendRepository();
  const friendIds = async (userId: string) =>
    [...friendships].flatMap((pair) => {
      const [a, b] = pair.split(":");
      if (a === userId && b) return [b];
      if (b === userId && a) return [a];
      return [];
    });
  const packs = createPersonalPackService({ repository });
  const shares = createPackShareService({
    repository,
    packs,
    friendIds,
    areFriends: async (userId, otherId) => (await friendIds(userId)).includes(otherId),
    blockedIds: (userId) => friendRepository.blockedEitherWay(userId),
  });
  const app = createRouter();
  app.route("/", createPersonalPackRoutes({ packs, shares, accounts }));
  app.route("/", createPackShareRoutes({ shares, accounts }));

  async function player(pseudo: string): Promise<Player> {
    const result = await accounts.register({
      email: `${pseudo.toLowerCase()}@example.com`,
      password: "motdepasse",
      pseudo,
    });
    if (!result.ok) throw new Error(result.code);
    pseudos.set(result.account.id, pseudo);
    const headers = { ...sessionCookie(result.token), "Content-Type": "application/json" };
    return {
      id: result.account.id,
      call: async (method, path, body) =>
        app.request(path, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
    };
  }

  const befriend = (a: Player, b: Player) => friendships.add(`${a.id}:${b.id}`);

  const ownSound = (owner: Player) => {
    const id = crypto.randomUUID();
    sounds.set(id, { active: true, ownerId: owner.id });
    return id;
  };

  const block = (blocker: Player, blocked: Player) =>
    friendRepository.block(blocker.id, blocked.id);

  return { app, player, befriend, block, ownSound, repository };
}

export async function createPack(owner: Player, name = "Mes sons") {
  const res = await owner.call("POST", "/me/packs", { name });
  return (await res.json()) as { id: string; shareCode: string | null; visibility: string };
}
