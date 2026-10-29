import { S3Client, type S3Options } from "bun";
import { env } from "../lib/env";

export type StorageData = Blob | ArrayBuffer | string;

/** `slice` suit `Blob.slice` : `end` exclu. Rien n'est téléchargé avant la lecture de la tranche. */
export type StoredFile = { size: number; slice(start: number, end: number): Blob };

export interface Storage {
  upload(key: string, data: StorageData, type: string): Promise<void>;
  read(key: string): Promise<StoredFile | null>;
  getUrl(key: string, expiresInSeconds?: number): string;
  exists(key: string): Promise<boolean>;
  delete(key: string): Promise<void>;
  check(): Promise<void>;
}

export function createS3Storage(options: S3Options): Storage {
  const client = new S3Client(options);
  return {
    async upload(key, data, type) {
      await client.write(key, data, { type });
    },
    async read(key) {
      const file = client.file(key);
      try {
        const { size } = await file.stat();
        return { size, slice: (start, end) => file.slice(start, end) };
      } catch (err) {
        if ((err as { code?: string }).code === "NoSuchKey") return null;
        throw err;
      }
    },
    getUrl(key, expiresInSeconds = 3600) {
      return client.presign(key, { expiresIn: expiresInSeconds });
    },
    exists(key) {
      return client.exists(key);
    },
    delete(key) {
      return client.delete(key);
    },
    async check() {
      await client.list({ maxKeys: 1 });
    },
  };
}

export function createMemoryStorage(): Storage {
  const files = new Map<string, Uint8Array>();
  return {
    async upload(key, data) {
      files.set(key, await new Response(data).bytes());
    },
    async read(key) {
      const bytes = files.get(key);
      if (!bytes) return null;
      return { size: bytes.length, slice: (start, end) => new Blob([bytes.slice(start, end)]) };
    },
    getUrl(key) {
      return `memory://${key}`;
    },
    async exists(key) {
      return files.has(key);
    },
    async delete(key) {
      files.delete(key);
    },
    async check() {},
  };
}

export const storage = createS3Storage(env.s3);
