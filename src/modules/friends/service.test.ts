import { describe, expect, spyOn, test } from "bun:test";
import { testAccounts } from "../../testing/account-fixtures";
import { createFriendEvents } from "./events";
import { createMemoryFriendRepository } from "./memory-repository";
import { createPresence } from "./presence";
import { createFriendService } from "./service";

async function setup() {
  const { repository: accounts, service: accountService } = testAccounts();
  const repository = createMemoryFriendRepository();
  const changes: string[][] = [];
  const events = createFriendEvents();
  events.onFriendsChanged((ids) => changes.push([...ids]));
  const friends = createFriendService({
    repository,
    accounts,
    presence: createPresence(),
    events,
  });
  async function register(pseudo: string) {
    const result = await accountService.register({
      email: `${pseudo.toLowerCase()}@example.com`,
      password: "motdepasse",
      pseudo,
    });
    if (!result.ok) throw new Error(result.code);
    return result.account.id;
  }
  return {
    repository,
    friends,
    changes,
    alice: await register("Alice"),
    bob: await register("Bob"),
  };
}

describe("écritures concurrentes", () => {
  test("une demande croisée écrite entre la lecture et l'écriture devient une amitié", async () => {
    const { repository, friends, alice, bob } = await setup();
    spyOn(repository, "find").mockImplementationOnce(async () => {
      await repository.request(bob, alice);
      return null;
    });

    expect(await friends.request(alice, "Bob")).toEqual({ ok: true });
    expect(await friends.areFriends(alice, bob)).toBe(true);
  });

  test("accepter une demande retirée entre-temps répond REQUEST_NOT_FOUND", async () => {
    const { friends, changes, alice, bob } = await setup();
    await friends.request(bob, "Alice");
    await friends.decline(bob, alice);
    changes.length = 0;

    expect(await friends.accept(alice, bob)).toEqual({ ok: false, code: "REQUEST_NOT_FOUND" });
    expect(changes).toEqual([]);
  });

  test("abandonne si la course se répète", async () => {
    const { repository, friends, alice, bob } = await setup();
    await repository.request(bob, alice);
    spyOn(repository, "find").mockResolvedValue(null);

    await expect(friends.request(alice, "Bob")).rejects.toThrow();
  });
});
