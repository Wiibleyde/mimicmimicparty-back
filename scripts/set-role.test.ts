import { expect, test } from "bun:test";
import { testAccounts } from "../src/testing/account-fixtures";
import { setRole } from "./set-role";

async function withAlice() {
  const { repository, service } = testAccounts();
  await service.register({ email: "alice@example.com", password: "motdepasse", pseudo: "Alice" });
  return repository;
}

test("donne un rôle à un compte d'après son e-mail, casse ignorée", async () => {
  const repository = await withAlice();
  expect(await setRole(repository, " Alice@Example.com ", "admin")).toBe(0);
  expect((await repository.findByEmail("alice@example.com"))?.role).toBe("ADMIN");
});

test.each([
  ["un rôle inconnu", "alice@example.com", "ROOT"],
  ["un e-mail inconnu", "bob@example.com", "MODERATOR"],
])("échoue avec %s", async (_, email, role) => {
  expect(await setRole(await withAlice(), email, role)).toBe(1);
});
