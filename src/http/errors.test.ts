import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test";
import { createRoute, z } from "@hono/zod-openapi";
import { HTTPException } from "hono/http-exception";
import { errorReporter } from "../infra/sentry";
import { logger } from "../lib/logger";
import { app } from "./app";
import { errorHandler } from "./errors";
import { createRouter } from "./router";

const echoRoute = createRoute({
  method: "get",
  path: "/echo",
  request: { query: z.object({ n: z.coerce.number().int() }) },
  responses: {
    200: {
      description: "Écho",
      content: { "application/json": { schema: z.object({ n: z.number() }) } },
    },
  },
});

const testApp = createRouter()
  .openapi(echoRoute, (c) => c.json({ n: c.req.valid("query").n }, 200))
  .get("/boom", () => {
    throw new Error("boom");
  })
  .get("/forbidden", () => {
    throw new HTTPException(403, { message: "Interdit" });
  })
  .get("/unavailable", () => {
    throw new HTTPException(503, { message: "Indisponible" });
  });
testApp.onError(errorHandler);

describe("remontée des erreurs à Sentry", () => {
  const capture = spyOn(errorReporter, "capture");

  afterEach(() => capture.mockClear());
  afterAll(() => capture.mockRestore());

  test("remonte une exception non gérée", async () => {
    await testApp.request("/boom");
    expect(capture).toHaveBeenCalledWith(expect.any(Error), expect.any(Object));
  });

  test("remonte une HTTPException 5xx", async () => {
    await testApp.request("/unavailable");
    expect(capture).toHaveBeenCalledTimes(1);
  });

  test("ne remonte pas les erreurs 4xx", async () => {
    await testApp.request("/forbidden");
    await testApp.request("/echo?n=abc");
    await app.request("/nope");
    expect(capture).not.toHaveBeenCalled();
  });
});

describe("erreurs JSON", () => {
  test("renvoie un 404 JSON sur une route inconnue", async () => {
    const res = await app.request("/nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: "NOT_FOUND", message: "Route introuvable" },
    });
  });

  test("renvoie un 400 JSON quand la validation échoue", async () => {
    const res = await testApp.request("/echo?n=abc");
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "INVALID_REQUEST" } });
  });

  test("laisse passer une requête valide", async () => {
    const res = await testApp.request("/echo?n=3");
    expect(await res.json()).toEqual({ n: 3 });
  });

  test("renvoie un 500 JSON sans détail sur une exception et logue la stack", async () => {
    const error = spyOn(logger, "error");
    const res = await testApp.request("/boom");
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      "Unhandled error",
    );
    error.mockRestore();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      error: { code: "INTERNAL_ERROR", message: "Erreur interne" },
    });
  });

  test("conserve le statut d'une HTTPException", async () => {
    const res = await testApp.request("/forbidden");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: { code: "HTTP_ERROR", message: "Interdit" } });
  });
});
