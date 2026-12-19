import { describe, expect, test } from "bun:test";
import { cookieToken, sessionCookie, testAccounts } from "../../testing/account-fixtures";
import { createAuthRoutes } from "./routes";

const alice = { email: "Alice@Example.com", password: "motdepasse", pseudo: " Alice " };

function setup() {
  const accounts = testAccounts();
  return { ...accounts, router: createAuthRoutes(accounts.service) };
}

function post(
  router: ReturnType<typeof setup>["router"],
  path: string,
  body?: unknown,
  token?: string,
) {
  return router.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token && sessionCookie(token)) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("POST /auth/register", () => {
  test("crée le compte et pose un cookie HttpOnly", async () => {
    const { router } = setup();
    const res = await post(router, "/auth/register", alice);
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      email: "alice@example.com",
      pseudo: "Alice",
      avatarUrl: null,
      role: "PLAYER",
    });
    const cookie = res.headers.get("Set-Cookie") ?? "";
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/");
    expect(cookieToken(res)).toBeString();
  });

  test.each([
    ["un e-mail invalide", { email: "pas-un-email" }],
    ["un mot de passe trop court", { password: "court" }],
    ["un pseudo trop court", { pseudo: "Al" }],
    ["un pseudo avec des caractères interdits", { pseudo: "Alice<script>" }],
  ])("refuse %s", async (_, override) => {
    const res = await post(setup().router, "/auth/register", { ...alice, ...override });
    expect(res.status).toBe(400);
  });

  test("refuse un e-mail déjà pris en 409", async () => {
    const { router } = setup();
    await post(router, "/auth/register", alice);
    const res = await post(router, "/auth/register", { ...alice, pseudo: "Bob" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "EMAIL_TAKEN" } });
  });
});

describe("POST /auth/login", () => {
  test("connecte avec l'e-mail sans tenir compte de la casse", async () => {
    const { router } = setup();
    await post(router, "/auth/register", alice);
    const res = await post(router, "/auth/login", {
      email: "ALICE@example.com",
      password: alice.password,
    });
    expect(res.status).toBe(200);
    expect(cookieToken(res)).toBeString();
  });

  test("répond 401 INVALID_CREDENTIALS sur un mauvais mot de passe", async () => {
    const { router } = setup();
    await post(router, "/auth/register", alice);
    const res = await post(router, "/auth/login", {
      email: alice.email,
      password: "faux-mot-de-passe",
    });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: { code: "INVALID_CREDENTIALS" } });
  });

  test("répond 403 ACCOUNT_BANNED à un compte banni", async () => {
    const { router, repository } = setup();
    const created = (await (await post(router, "/auth/register", alice)).json()) as { id: string };
    repository.save({ id: created.id, bannedAt: new Date(), bannedUntil: null });
    const res = await post(router, "/auth/login", { email: alice.email, password: alice.password });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({
      error: { code: "ACCOUNT_BANNED", message: "Compte banni définitivement" },
    });
  });
});

describe("GET /auth/me", () => {
  test("renvoie le compte de la session", async () => {
    const { router } = setup();
    const token = cookieToken(await post(router, "/auth/register", alice)) ?? "";
    const res = await router.request("/auth/me", { headers: sessionCookie(token) });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ pseudo: "Alice" });
  });

  test("répond 401 sans session et efface un cookie invalide", async () => {
    const { router } = setup();
    expect((await router.request("/auth/me")).status).toBe(401);
    const res = await router.request("/auth/me", { headers: sessionCookie("inconnu") });
    expect(res.status).toBe(401);
    expect(res.headers.get("Set-Cookie")).toContain("Max-Age=0");
  });
});

test("POST /auth/logout supprime la session", async () => {
  const { router } = setup();
  const token = cookieToken(await post(router, "/auth/register", alice)) ?? "";
  const res = await post(router, "/auth/logout", undefined, token);
  expect(res.status).toBe(204);
  expect(res.headers.get("Set-Cookie")).toContain("Max-Age=0");
  expect((await router.request("/auth/me", { headers: sessionCookie(token) })).status).toBe(401);
});
