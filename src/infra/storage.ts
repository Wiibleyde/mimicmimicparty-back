import { S3Client, type S3Options } from "bun";
import { env } from "../lib/env";

export type StorageData = Blob | ArrayBuffer | string;

export interface Storage {
  upload(key: string, data: StorageData, type: string): Promise<void>;
  read(key: string): Promise<Blob | null>;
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
      return (await file.exists()) ? file : null;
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
  const files = new Map<string, Blob>();
  return {
    async upload(key, data, type) {
      files.set(key, new Blob([data], { type }));
    },
    async read(key) {
      return files.get(key) ?? null;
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
