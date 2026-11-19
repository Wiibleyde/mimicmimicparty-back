import { describe, expect, test } from "bun:test";
import { createTakeStore } from "./store";

const mp3 = new Uint8Array([1, 2, 3]).buffer;

describe("createTakeStore", () => {
  test("une prise réservée n'est lisible qu'une fois enregistrée", () => {
    const store = createTakeStore();
    expect(store.claim("12345", "round-1", "alice")).toBe(true);
    expect(store.get("12345", "round-1", "alice")).toBeUndefined();
    expect(store.save("12345", "round-1", "alice", mp3)).toBe(true);
    expect(store.get("12345", "round-1", "alice")).toBe(mp3);
  });

  test("une seule réservation par joueur et par round, libérable", () => {
    const store = createTakeStore();
    expect(store.claim("12345", "round-1", "alice")).toBe(true);
    expect(store.claim("12345", "round-1", "alice")).toBe(false);
    store.release("12345", "round-1", "alice");
    expect(store.claim("12345", "round-1", "alice")).toBe(true);
  });

  test("un nouveau round remplace les prises du précédent", () => {
    const store = createTakeStore();
    store.claim("12345", "round-1", "alice");
    store.save("12345", "round-1", "alice", mp3);
    expect(store.claim("12345", "round-2", "alice")).toBe(true);
    expect(store.get("12345", "round-1", "alice")).toBeUndefined();
    expect(store.save("12345", "round-1", "alice", mp3)).toBe(false);
  });

  test("clear vide la salle, une conversion en cours n'est plus enregistrée", () => {
    const store = createTakeStore();
    store.claim("12345", "round-1", "alice");
    store.claim("12345", "round-1", "bob");
    store.save("12345", "round-1", "bob", mp3);
    store.claim("67890", "round-9", "carol");
    store.save("67890", "round-9", "carol", mp3);
    store.clear("12345");
    expect(store.get("12345", "round-1", "bob")).toBeUndefined();
    expect(store.save("12345", "round-1", "alice", mp3)).toBe(false);
    expect(store.get("67890", "round-9", "carol")).toBe(mp3);
  });

  test("la conversion du round N finie après la réservation du round N+1 n'est pas gardée", () => {
    const store = createTakeStore();
    expect(store.claim("12345", "round-1", "alice")).toBe(true);
    expect(store.claim("12345", "round-2", "alice")).toBe(true);
    expect(store.save("12345", "round-1", "alice", mp3)).toBe(false);
    expect(store.get("12345", "round-1", "alice")).toBeUndefined();
    expect(store.get("12345", "round-2", "alice")).toBeUndefined();
    expect(store.claim("12345", "round-2", "alice")).toBe(false);
    store.release("12345", "round-1", "alice");
    expect(store.claim("12345", "round-2", "alice")).toBe(false);
  });
});
