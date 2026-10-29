import { logger } from "../lib/logger";

export interface GarageInitOptions {
  adminUrl: string;
  adminToken: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  retryDelayMs?: number;
  maxAttempts?: number;
  requestTimeoutMs?: number;
}

interface NodeAssignedRole {
  zone: string;
  capacity: number | null;
  tags: string[];
}

interface ClusterStatus {
  layoutVersion: number;
  nodes: { id: string; role: NodeAssignedRole | null }[];
}

// Poids de répartition des partitions entre nœuds, pas un quota : un nœud unique n'est pas limité à 1 Go.
const nodeCapacityBytes = 1_000_000_000;

export async function initGarage(options: GarageInitOptions, fetchImpl: typeof fetch = fetch) {
  const { adminUrl, adminToken, bucket, accessKeyId, secretAccessKey } = options;
  const { retryDelayMs = 1_000, maxAttempts = 30, requestTimeoutMs = 5_000 } = options;

  async function request(path: string, body?: unknown) {
    const res = await fetchImpl(`${adminUrl}/v2/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(requestTimeoutMs),
    });
    if (res.ok || res.status === 404) return res;
    throw new Error(`Garage ${path} : ${res.status} ${await res.text()}`);
  }

  async function call<T>(path: string, body?: unknown): Promise<T> {
    const res = await request(path, body);
    if (!res.ok) throw new Error(`Garage ${path} : ${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  }

  async function find<T>(path: string): Promise<T | undefined> {
    const res = await request(path);
    return res.ok ? ((await res.json()) as T) : undefined;
  }

  async function waitForGarage() {
    for (let attempt = 1; ; attempt++) {
      try {
        return await call<ClusterStatus>("GetClusterStatus");
      } catch (error) {
        if (!isUnreachable(error)) throw error;
        if (attempt >= maxAttempts) {
          throw new Error(`Garage injoignable sur ${adminUrl} après ${attempt} tentatives`, {
            cause: error,
          });
        }
      }
      await Bun.sleep(retryDelayMs);
    }
  }

  const status = await waitForGarage();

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

  let bucketInfo = await find<{ id: string }>(
    `GetBucketInfo?globalAlias=${encodeURIComponent(bucket)}`,
  );
  if (!bucketInfo) {
    bucketInfo = await call<{ id: string }>("CreateBucket", { globalAlias: bucket });
    logger.info({ bucket }, "garage bucket created");
  }

  const key = await find(`GetKeyInfo?id=${encodeURIComponent(accessKeyId)}`);
  if (!key) {
    await call("ImportKey", { accessKeyId, secretAccessKey, name: "mimic-back" });
    logger.info({ accessKeyId }, "garage key imported");
  }

  await call("AllowBucketKey", {
    bucketId: bucketInfo.id,
    accessKeyId,
    permissions: { read: true, write: true, owner: false },
  });
  logger.info({ bucket }, "garage ready");
}

function isUnreachable(error: unknown) {
  return (
    error instanceof TypeError || (error instanceof DOMException && error.name === "TimeoutError")
  );
}
