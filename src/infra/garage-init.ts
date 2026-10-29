import { logger } from "../lib/logger";

export interface GarageInitOptions {
  adminUrl: string;
  adminToken: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  retryDelayMs?: number;
  maxAttempts?: number;
}

interface ClusterStatus {
  layoutVersion: number;
  nodes: { id: string; role: unknown }[];
}

const nodeCapacityBytes = 1_000_000_000;

export async function initGarage(options: GarageInitOptions, fetchImpl: typeof fetch = fetch) {
  const { adminUrl, adminToken, bucket, accessKeyId, secretAccessKey } = options;

  async function call<T>(path: string, body?: unknown): Promise<T | undefined> {
    const res = await fetchImpl(`${adminUrl}/v2/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 404) return undefined;
    if (!res.ok) throw new Error(`Garage ${path} : ${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  }

  const status = await waitForGarage(() => call<ClusterStatus>("GetClusterStatus"), options);

  const unassigned = status.nodes.filter((node) => node.role === null);
  if (unassigned.length > 0) {
    await call("UpdateClusterLayout", {
      roles: unassigned.map((node) => ({
        id: node.id,
        zone: "dc1",
        capacity: nodeCapacityBytes,
        tags: [],
      })),
    });
    await call("ApplyClusterLayout", { version: status.layoutVersion + 1 });
    logger.info({ nodes: unassigned.length }, "garage layout applied");
  }

  let bucketInfo = await call<{ id: string }>(
    `GetBucketInfo?globalAlias=${encodeURIComponent(bucket)}`,
  );
  if (!bucketInfo) {
    bucketInfo = await call<{ id: string }>("CreateBucket", { globalAlias: bucket });
    logger.info({ bucket }, "garage bucket created");
  }

  const key = await call(`GetKeyInfo?id=${encodeURIComponent(accessKeyId)}`);
  if (!key) {
    await call("ImportKey", { accessKeyId, secretAccessKey, name: "mimic-back" });
    logger.info({ accessKeyId }, "garage key imported");
  }

  await call("AllowBucketKey", {
    bucketId: bucketInfo?.id,
    accessKeyId,
    permissions: { read: true, write: true, owner: false },
  });
  logger.info({ bucket }, "garage ready");
}

async function waitForGarage<T>(
  getStatus: () => Promise<T | undefined>,
  { retryDelayMs = 1_000, maxAttempts = 30 }: GarageInitOptions,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      const status = await getStatus();
      if (status) return status;
    } catch (error) {
      if (attempt >= maxAttempts) throw error;
    }
    if (attempt >= maxAttempts) throw new Error("Garage ne répond pas");
    await Bun.sleep(retryDelayMs);
  }
}
