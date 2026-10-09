import { describe, expect, test } from "bun:test";
import { env } from "../lib/env";
import { createMemoryStorage, createS3Storage, type Storage } from "./storage";

function describeStorage(name: string, createStorage: () => Storage) {
  describe(name, () => {
    test("upload, existence puis suppression", async () => {
      const storage = createStorage();
      const key = `test/${crypto.randomUUID()}.txt`;

      expect(await storage.exists(key)).toBe(false);
      await storage.upload(key, "hello", "text/plain");
      expect(await storage.exists(key)).toBe(true);

      await storage.delete(key);
      expect(await storage.exists(key)).toBe(false);
    });
  });
}

describeStorage("memory storage", createMemoryStorage);

describe.skipIf(!env.s3.endpoint)("s3 storage", () => {
  describeStorage("contrat", () => createS3Storage(env.s3));

  test("le fichier est lisible via l'URL signée", async () => {
    const storage = createS3Storage(env.s3);
    const key = `test/${crypto.randomUUID()}.txt`;
    await storage.upload(key, "hello", "text/plain");

    const res = await fetch(storage.getUrl(key));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toStartWith("text/plain");
    expect(await res.text()).toBe("hello");

    await storage.delete(key);
  });
});
