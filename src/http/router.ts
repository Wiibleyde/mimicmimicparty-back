import { OpenAPIHono } from "@hono/zod-openapi";
import { validationHook } from "./errors";

export function createRouter() {
  return new OpenAPIHono({ defaultHook: validationHook });
}
