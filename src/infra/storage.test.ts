import { describe, expect, test } from "bun:test";
import { env } from "../lib/env";
import { createMemoryStorage, createS3Storage, type Storage } from "./storage";

function describeStorage(name: string, createStorage: () => Storage) {
  describe(name, () => {
    test("upload, existence puis suppression", async () => {
      const storage = createStorage();
      const key = `test/${crypto.randomUUID()}.txt`;

      try {
        expect(await storage.exists(key)).toBe(false);
        await storage.upload(key, "hello", "text/plain");
        expect(await storage.exists(key)).toBe(true);
        const file = await storage.read(key);
        expect(file?.size).toBe(5);
        expect(await file?.slice(1, 4).text()).toBe("ell");
      } finally {
        await storage.delete(key);
      }
      expect(await storage.exists(key)).toBe(false);
      expect(await storage.read(key)).toBeNull();
    });

    test("check réussit quand le stockage est joignable", async () => {
      await createStorage().check();
    });
  });
}

describeStorage("memory storage", createMemoryStorage);

describe.skipIf(process.env.S3_INTEGRATION !== "1")("s3 storage", () => {
  describeStorage("contrat", () => createS3Storage(env.s3));

  test("check échoue si le bucket n'existe pas", async () => {
    const storage = createS3Storage({ ...env.s3, bucket: `missing-${crypto.randomUUID()}` });
    await expect(storage.check()).rejects.toThrow();
  });
});
