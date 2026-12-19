import { describe, expect, test } from "bun:test";
import { createRouter } from "../../http/router";
import { sessionCookie, testAccounts } from "../../testing/account-fixtures";
import { createMemoryPackRepository } from "./memory-repository";
import { createPackShopRoutes } from "./shop-routes";
import { createPackShopService } from "./shop-service";

const SOUND = "00000000-0000-4000-8000-0000000000b1";

async function setup() {
  const { service: accounts } = testAccounts();
  const repository = createMemoryPackRepository(new Map([[SOUND, { active: true }]]));
  const app = createRouter();
  app.route("/", createPackShopRoutes({ shop: createPackShopService({ repository }), accounts }));
  const pack = async (name: string, accessType: "FREE" | "SHOP", published = true) => {
    const created = await repository.create({ name, accessType, ownerId: null });
    if (created === "CONFLICT") throw new Error(name);
    await repository.setSounds(created.id, [SOUND]);
    await repository.update(created.id, { published });
    return created.id;
  };
  const register = async (pseudo: string) => {
    const result = await accounts.register({
      email: `${pseudo}@example.com`,
      password: "motdepasse",
      pseudo,
    });
    if (!result.ok) throw new Error(result.code);
    return (method: string, path: string) =>
      app.request(path, { method, headers: sessionCookie(result.token) });
  };
  const anonymous = (path: string) => app.request(path);
  return { pack, register, anonymous };
}

type Listed = {
  packs: {
    id: string;
    name: string;
    coverUrl: null;
    owned: boolean;
    soundCount: number;
    previewUrl: string;
  }[];
};

describe("boutique de packs", () => {
  test("liste sans compte les packs SHOP publiés, jamais les autres", async () => {
    const { pack, anonymous } = await setup();
    const shop = await pack("Boutique", "SHOP");
    await pack("Libre", "FREE");
    await pack("Brouillon", "SHOP", false);
    const res = await anonymous("/shop/packs");
    expect(res.status).toBe(200);
    const { packs } = (await res.json()) as Listed;
    expect(packs).toEqual([
      {
        id: shop,
        name: "Boutique",
        soundCount: 1,
        coverUrl: null,
        previewUrl: `/sounds/${SOUND}/playback.mp3`,
        owned: false,
      },
    ]);
  });

  test("obtenir est idempotent, y compris en parallèle, et marque le pack comme obtenu", async () => {
    const { pack, register, anonymous } = await setup();
    const shop = await pack("Boutique", "SHOP");
    const alice = await register("alice");
    const results = await Promise.all([1, 2, 3].map(() => alice("POST", `/me/shop/packs/${shop}`)));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await results[0]?.json()).toMatchObject({ id: shop, owned: true });
    const mine = (await (await alice("GET", "/me/shop/packs")).json()) as Listed;
    expect(mine.packs.map((p) => p.id)).toEqual([shop]);
    const listed = (await (await alice("GET", "/shop/packs")).json()) as Listed;
    expect(listed.packs[0]?.owned).toBe(true);
    const guest = (await (await anonymous("/shop/packs")).json()) as Listed;
    expect(guest.packs[0]?.owned).toBe(false);
  });

  test("exige un compte et refuse un pack inconnu, gratuit ou non publié", async () => {
    const { pack, register, anonymous } = await setup();
    const shop = await pack("Boutique", "SHOP");
    expect((await anonymous(`/me/shop/packs`)).status).toBe(401);
    expect((await anonymous(`/me/shop/packs/${shop}`)).status).toBe(401);
    const bob = await register("bob");
    const refused = [
      crypto.randomUUID(),
      await pack("Libre", "FREE"),
      await pack("Brouillon", "SHOP", false),
    ];
    for (const id of refused) {
      const res = await bob("POST", `/me/shop/packs/${id}`);
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ error: { code: "PACK_NOT_FOUND" } });
    }
    expect(((await (await bob("GET", "/me/shop/packs")).json()) as Listed).packs).toEqual([]);
  });
});
