import { OpenAPIHono } from "@hono/zod-openapi";
import { validationHook } from "../lib/errors";

export function createRouter() {
  return new OpenAPIHono({ defaultHook: validationHook });
}
