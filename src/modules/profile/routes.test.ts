import { describe, expect, test } from "bun:test";
import { limits } from "../../lib/limits";
import { brokenImages, fakeImages, PNG } from "../../testing/image-fixtures";
import { profileSetup } from "./routes-fixtures";

type AccountBody = { pseudo: string; avatarUrl: string | null };

const patchPseudo = (setup: Awaited<ReturnType<typeof profileSetup>>, pseudo: string) =>
  setup.router.request("/me", {
    method: "PATCH",
    headers: { ...setup.headers, "Content-Type": "application/json" },
    body: JSON.stringify({ pseudo }),
  });

const uploadAvatar = (setup: Awaited<ReturnType<typeof profileSetup>>, body: Uint8Array) =>
  setup.router.request("/me/avatar", {
    method: "POST",
    headers: { ...setup.headers, "Content-Type": "image/png" },
    body,
  });

describe("PATCH /me", () => {
  test("change le pseudo, y compris sa seule casse", async () => {
    const setup = await profileSetup();
    const res = await patchPseudo(setup, "ALICE");
    expect(res.status).toBe(200);
    expect(((await res.json()) as AccountBody).pseudo).toBe("ALICE");
  });

  test("refuse le pseudo d'un autre compte en 409", async () => {
    const res = await patchPseudo(await profileSetup(), "bob");
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "PSEUDO_TAKEN" } });
  });

  test("répond 401 sans session", async () => {
    const setup = await profileSetup();
    const res = await setup.router.request("/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pseudo: "Carole" }),
    });
    expect(res.status).toBe(401);
  });
});

describe("POST /me/avatar", () => {
  test("enregistre l'avatar converti et le sert sous avatarUrl", async () => {
    const setup = await profileSetup();
    const res = await uploadAvatar(setup, PNG);
    expect(res.status).toBe(200);
    const { avatarUrl } = (await res.json()) as AccountBody;
    expect(avatarUrl).toMatch(/^\/avatars\/[0-9a-f-]{36}\.webp$/);
    const image = await setup.router.request(avatarUrl ?? "");
    expect(image.status).toBe(200);
    expect(image.headers.get("Content-Type")).toBe("image/webp");
    expect(await image.text()).toBe("RIFF....WEBP");
  });

  test("supprime l'ancien avatar quand on le remplace", async () => {
    const setup = await profileSetup();
    const first = ((await (await uploadAvatar(setup, PNG)).json()) as AccountBody).avatarUrl;
    await uploadAvatar(setup, PNG);
    expect((await setup.router.request(first ?? "")).status).toBe(404);
  });

  test.each([
    [
      "un format non reconnu",
      fakeImages(),
      new TextEncoder().encode("GIF89a"),
      415,
      "UNSUPPORTED_FORMAT",
    ],
    [
      "une image illisible",
      fakeImages({ dimensions: async () => null }),
      PNG,
      422,
      "INVALID_IMAGE",
    ],
    ["une conversion en échec", brokenImages, PNG, 422, "INVALID_IMAGE"],
    [
      "une image trop grande",
      fakeImages({ dimensions: async () => ({ width: 5000, height: 10 }) }),
      PNG,
      422,
      "IMAGE_DIMENSIONS_TOO_LARGE",
    ],
  ])("refuse %s", async (_, images, body, status, code) => {
    const res = await uploadAvatar(await profileSetup(images), body);
    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({ error: { code } });
  });

  test("refuse un fichier de plus de 2 Mio en 413", async () => {
    const res = await uploadAvatar(await profileSetup(), new Uint8Array(limits.avatarMaxBytes + 1));
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ error: { code: "AVATAR_TOO_LARGE" } });
  });

  test("répond 401 sans session, sans lire le corps", async () => {
    const setup = await profileSetup();
    const res = await setup.router.request("/me/avatar", { method: "POST", body: PNG });
    expect(res.status).toBe(401);
  });
});

test("DELETE /me/avatar supprime l'avatar", async () => {
  const setup = await profileSetup();
  const uploaded = ((await (await uploadAvatar(setup, PNG)).json()) as AccountBody).avatarUrl;
  const res = await setup.router.request("/me/avatar", {
    method: "DELETE",
    headers: setup.headers,
  });
  expect(res.status).toBe(200);
  expect(((await res.json()) as AccountBody).avatarUrl).toBeNull();
  expect((await setup.router.request(uploaded ?? "")).status).toBe(404);
});

test("GET /avatars/{file} répond 404 pour un avatar inconnu", async () => {
  const setup = await profileSetup();
  const res = await setup.router.request(`/avatars/${crypto.randomUUID()}.webp`);
  expect(res.status).toBe(404);
});
