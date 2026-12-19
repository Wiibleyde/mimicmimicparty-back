import { describe, expect, test } from "bun:test";
import { testAccounts } from "../../testing/account-fixtures";

const alice = { email: "alice@example.com", password: "motdepasse", pseudo: "Alice" };
const DAY_MS = 24 * 60 * 60 * 1000;

function clock() {
  let current = Date.UTC(2026, 11, 8);
  return { now: () => new Date(current), advance: (ms: number) => (current += ms) };
}

async function registered(now?: () => Date) {
  const accounts = testAccounts(now);
  const result = await accounts.service.register(alice);
  if (!result.ok) throw new Error(result.code);
  return { ...accounts, account: result.account, token: result.token };
}

describe("register", () => {
  test("crée le compte avec le rôle joueur et ouvre une session", async () => {
    const { service, account, token } = await registered();
    expect(account).toMatchObject({ email: alice.email, pseudo: "Alice", role: "PLAYER" });
    expect((await service.authenticate(token))?.account.id).toBe(account.id);
  });

  test("refuse un e-mail ou un pseudo déjà pris, casse du pseudo ignorée", async () => {
    const { service } = await registered();
    expect(await service.register({ ...alice, pseudo: "Bob" })).toEqual({
      ok: false,
      code: "EMAIL_TAKEN",
    });
    expect(await service.register({ ...alice, email: "bob@example.com", pseudo: "ALICE" })).toEqual(
      { ok: false, code: "PSEUDO_TAKEN" },
    );
  });
});

describe("login", () => {
  test("ouvre une nouvelle session avec le bon mot de passe", async () => {
    const { service, token } = await registered();
    const result = await service.login(alice);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.token).not.toBe(token);
  });

  test("répond la même erreur pour un e-mail inconnu et un mauvais mot de passe", async () => {
    const { service } = await registered();
    const invalid = { ok: false, code: "INVALID_CREDENTIALS" } as const;
    expect(await service.login({ ...alice, password: "faux-mot-de-passe" })).toEqual(invalid);
    expect(await service.login({ ...alice, email: "inconnu@example.com" })).toEqual(invalid);
  });

  test("refuse un compte banni, seulement avec le bon mot de passe", async () => {
    const { service, repository, account } = await registered();
    const until = new Date(Date.now() + DAY_MS);
    repository.save({ id: account.id, bannedAt: new Date(), bannedUntil: until });
    expect(await service.login(alice)).toEqual({ ok: false, code: "ACCOUNT_BANNED", until });
    expect(await service.login({ ...alice, password: "faux-mot-de-passe" })).toMatchObject({
      code: "INVALID_CREDENTIALS",
    });
  });

  test("accepte un compte dont le ban temporaire est terminé", async () => {
    const { service, repository, account } = await registered();
    repository.save({ id: account.id, bannedAt: new Date(0), bannedUntil: new Date(1) });
    expect((await service.login(alice)).ok).toBe(true);
  });
});

describe("authenticate", () => {
  test("refuse un jeton inconnu", async () => {
    const { service } = await registered();
    expect(await service.authenticate("inconnu")).toBeNull();
  });

  test("prolonge la session quand il lui reste moins de 15 jours", async () => {
    const time = clock();
    const { service, token } = await registered(time.now);
    expect((await service.authenticate(token))?.renewed).toBe(false);
    time.advance(16 * DAY_MS);
    expect((await service.authenticate(token))?.renewed).toBe(true);
    time.advance(29 * DAY_MS);
    expect((await service.authenticate(token))?.renewed).toBe(true);
  });

  test("supprime une session expirée", async () => {
    const time = clock();
    const { service, repository, token } = await registered(time.now);
    time.advance(31 * DAY_MS);
    expect(await service.authenticate(token)).toBeNull();
    expect(repository.sessionCount()).toBe(0);
  });

  test("refuse la session d'un compte banni sans la supprimer", async () => {
    const { service, repository, account, token } = await registered();
    repository.save({ id: account.id, bannedAt: new Date(), bannedUntil: null });
    expect(await service.authenticate(token)).toBeNull();
  });
});

test("logout supprime la session", async () => {
  const { service, token } = await registered();
  await service.logout(token);
  expect(await service.authenticate(token)).toBeNull();
});

test("deleteExpiredSessions ne garde que les sessions valides", async () => {
  const time = clock();
  const { service, repository } = await registered(time.now);
  time.advance(31 * DAY_MS);
  await service.login(alice);
  expect(await service.deleteExpiredSessions()).toBe(1);
  expect(repository.sessionCount()).toBe(1);
});
