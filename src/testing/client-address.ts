/** Bindings Bun d'une requête de test, pour que `getConnInfo` lise cette IP. */
export function fromAddress(address: string) {
  return { server: { requestIP: () => ({ address, family: "IPv4", port: 1234 }) } };
}
