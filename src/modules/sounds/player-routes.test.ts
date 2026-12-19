import { describe, expect, test } from "bun:test";
import { createMemoryStorage } from "../../infra/storage";
import { limits } from "../../lib/limits";
import { sessionCookie, testAccounts } from "../../testing/account-fixtures";
import { createMemorySoundRepository } from "./memory-repository";
import { createPersonalSoundService } from "./personal-service";
import { createPlayerSoundRoutes } from "./player-routes";
import { form } from "./routes-fixtures";
import { createSoundService } from "./service";
import { fakeAudio } from "./service-fixtures";

const wav = new Blob(["RIFF"], { type: "audio/wav" });

async function setup() {
  const repository = createMemorySoundRepository();
  const storage = createMemoryStorage();
  const sounds = createSoundService({ repository, storage, audio: fakeAudio() });
  const muted = new Set<string>();
  const personal = createPersonalSoundService({
    repository,
    files: storage,
    sounds,
    isMuted: async (userId) => muted.has(userId),
  });
  const { service: accounts } = testAccounts();
  const router = createPlayerSoundRoutes({ sounds, personal, accounts });

  async function player(pseudo: string) {
    const result = await accounts.register({
      email: `${pseudo.toLowerCase()}@example.com`,
      password: "motdepasse",
      pseudo,
    });
    if (!result.ok) throw new Error(result.code);
    const headers = sessionCookie(result.token);
    return {
      id: result.account.id,
      get: (path: string) => router.request(path, { headers }),
      remove: (path: string) => router.request(path, { method: "DELETE", headers }),
      upload: (name = "Mon rire", file: Blob = wav) =>
        router.request("/me/sounds", { method: "POST", headers, body: form({ file, name }) }),
    };
  }

  return { router, repository, storage, sounds, muted, player };
}

type Created = { id: string; name: string; playbackUrl: string };

describe("sons personnels", () => {
  test("exige une session", async () => {
    const { router } = await setup();
    expect((await router.request("/sounds")).status).toBe(401);
    expect((await router.request("/me/sounds")).status).toBe(401);
  });

  test("envoie un son, calcule ses features et le garde hors de la bibliothèque", async () => {
    const { repository, sounds, player } = await setup();
    const alice = await player("Alice");
    const res = await alice.upload();
    expect(res.status).toBe(201);
    const created = (await res.json()) as Created;
    expect(created).toMatchObject({
      name: "Mon rire",
      playbackUrl: `/sounds/${created.id}/playback.mp3`,
    });
    expect(repository.features(created.id)?.onsets.length).toBeGreaterThan(0);

    expect(await sounds.activeSoundIds()).toEqual([]);
    const library = (await (await alice.get("/sounds")).json()) as { total: number };
    expect(library.total).toBe(0);
    const mine = (await (await alice.get("/me/sounds")).json()) as { sounds: Created[] };
    expect(mine.sounds.map((s) => s.id)).toEqual([created.id]);
  });

  test("liste les sons actifs de la bibliothèque", async () => {
    const { sounds, player } = await setup();
    const added = await sounds.add({ file: wav, name: "Chat", aliases: [], category: "animaux" });
    if (!added.ok) throw new Error(added.code);
    await sounds.add({ file: wav, name: "Chien", aliases: [], category: "animaux" });
    const alice = await player("Alice");
    const res = await alice.get("/sounds?pageSize=1");
    expect(await res.json()).toMatchObject({
      total: 2,
      items: [{ name: "Chien", category: "animaux" }],
      categories: ["animaux"],
    });
  });

  test("refuse un compte rendu muet et un compte qui a atteint le quota", async () => {
    const { muted, repository, player } = await setup();
    const [alice, bob] = [await player("Alice"), await player("Bob")];
    muted.add(alice.id);
    const mutedRes = await alice.upload();
    expect(mutedRes.status).toBe(403);
    expect(await mutedRes.json()).toMatchObject({ error: { code: "ACCOUNT_MUTED" } });

    repository.countOwned = async () => limits.personalSoundsMax;
    const full = await bob.upload();
    expect(full.status).toBe(409);
    expect(await full.json()).toMatchObject({ error: { code: "TOO_MANY_SOUNDS" } });
  });

  test("supprime un son à soi et ses fichiers, pas celui d'un autre", async () => {
    const { storage, player } = await setup();
    const [alice, bob] = [await player("Alice"), await player("Bob")];
    const { id } = (await (await alice.upload()).json()) as Created;
    expect(await storage.read(`sounds/${id}/playback.mp3`)).not.toBeNull();

    expect((await bob.remove(`/me/sounds/${id}`)).status).toBe(404);
    expect((await alice.remove(`/me/sounds/${id}`)).status).toBe(204);
    expect(await storage.read(`sounds/${id}/playback.mp3`)).toBeNull();
    expect((await alice.remove(`/me/sounds/${id}`)).status).toBe(404);
  });

  test("refuse de supprimer un son signalé tant que la modération ne l'a pas traité", async () => {
    const { repository, storage, player } = await setup();
    const alice = await player("Alice");
    const { id } = (await (await alice.upload()).json()) as Created;
    repository.reported.add(id);
    const refused = await alice.remove(`/me/sounds/${id}`);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: { code: "SOUND_REPORTED" } });
    expect(await storage.read(`sounds/${id}/playback.mp3`)).not.toBeNull();
    repository.reported.delete(id);
    expect((await alice.remove(`/me/sounds/${id}`)).status).toBe(204);
  });
});
