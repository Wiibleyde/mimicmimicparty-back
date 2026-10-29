import { describe, expect, test } from "bun:test";
import { initGarage } from "./garage-init";

const options = {
  adminUrl: "http://garage:3903",
  adminToken: "token",
  bucket: "sounds",
  accessKeyId: "GK000000000000000000000000",
  secretAccessKey: "secret",
  retryDelayMs: 0,
};

function fakeGarage({
  unreachableAttempts = 0,
  failWith,
}: {
  unreachableAttempts?: number;
  failWith?: { path: string; status: number };
} = {}) {
  const state = {
    layoutVersion: 0,
    role: null as unknown,
    buckets: new Map<string, string>(),
    keys: new Set<string>(),
    grants: [] as unknown[],
    calls: [] as string[],
  };
  let attempts = 0;

  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace("/v2/", "");
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    state.calls.push(path);

    if (path === "GetClusterStatus" && attempts++ < unreachableAttempts) {
      throw new TypeError("connection refused");
    }
    if (path === failWith?.path) {
      return new Response("failure", { status: failWith.status });
    }
    switch (path) {
      case "GetClusterStatus":
        return Response.json({
          layoutVersion: state.layoutVersion,
          nodes: [{ id: "node", role: state.role }],
        });
      case "UpdateClusterLayout":
        state.role = body.roles[0];
        return Response.json({});
      case "ApplyClusterLayout":
        state.layoutVersion = body.version;
        return Response.json({});
      case "GetBucketInfo": {
        const id = state.buckets.get(url.searchParams.get("globalAlias") ?? "");
        return id ? Response.json({ id }) : new Response(null, { status: 404 });
      }
      case "CreateBucket":
        state.buckets.set(body.globalAlias, `id-${body.globalAlias}`);
        return Response.json({ id: `id-${body.globalAlias}` });
      case "GetKeyInfo":
        return state.keys.has(url.searchParams.get("id") ?? "")
          ? Response.json({})
          : new Response(null, { status: 404 });
      case "ImportKey":
        state.keys.add(body.accessKeyId);
        return Response.json({});
      case "AllowBucketKey":
        state.grants.push(body);
        return Response.json({});
    }
    return new Response("unknown", { status: 400 });
  }) as typeof fetch;

  return { state, fetchImpl };
}

describe("initGarage", () => {
  test("configure un Garage vide", async () => {
    const { state, fetchImpl } = fakeGarage();

    await initGarage(options, fetchImpl);

    expect(state.layoutVersion).toBe(1);
    expect(state.buckets.get("sounds")).toBe("id-sounds");
    expect(state.keys.has(options.accessKeyId)).toBe(true);
    expect(state.grants).toEqual([
      {
        bucketId: "id-sounds",
        accessKeyId: options.accessKeyId,
        permissions: { read: true, write: true, owner: false },
      },
    ]);
  });

  test("ne recrée rien au second passage", async () => {
    const { state, fetchImpl } = fakeGarage();
    await initGarage(options, fetchImpl);
    state.calls = [];

    await initGarage(options, fetchImpl);

    expect(state.layoutVersion).toBe(1);
    expect(state.calls).not.toContain("UpdateClusterLayout");
    expect(state.calls).not.toContain("CreateBucket");
    expect(state.calls).not.toContain("ImportKey");
  });

  test("attend que Garage réponde", async () => {
    const { state, fetchImpl } = fakeGarage({ unreachableAttempts: 2 });

    await initGarage(options, fetchImpl);

    expect(state.calls.filter((path) => path === "GetClusterStatus")).toHaveLength(3);
  });

  test("abandonne après le nombre maximal de tentatives", async () => {
    const { fetchImpl } = fakeGarage({ unreachableAttempts: 5 });

    await expect(initGarage({ ...options, maxAttempts: 3 }, fetchImpl)).rejects.toThrow(
      "Garage injoignable sur http://garage:3903 après 3 tentatives",
    );
  });

  test("ne réessaie pas sur une réponse HTTP en erreur", async () => {
    const { state, fetchImpl } = fakeGarage({
      failWith: { path: "GetClusterStatus", status: 401 },
    });

    await expect(initGarage(options, fetchImpl)).rejects.toThrow("Garage GetClusterStatus : 401");
    expect(state.calls).toEqual(["GetClusterStatus"]);
  });

  test("échoue si une écriture renvoie 404", async () => {
    const { fetchImpl } = fakeGarage({ failWith: { path: "AllowBucketKey", status: 404 } });

    await expect(initGarage(options, fetchImpl)).rejects.toThrow("Garage AllowBucketKey : 404");
  });
});
