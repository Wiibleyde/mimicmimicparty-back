import { z } from "@hono/zod-openapi";
import { limits } from "../lib/limits";
import type { Page, PageQuery } from "../lib/pagination";

const DEFAULT_PAGE_SIZE = 20;

export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(limits.adminPageSizeMax).default(DEFAULT_PAGE_SIZE),
});

export const pageSchema = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    total: z.number().int(),
    page: z.number().int(),
    pageSize: z.number().int(),
  });

export const pageBody = <T, U>(
  { items, total }: Page<T>,
  query: PageQuery,
  map: (item: T) => U,
) => ({
  items: items.map(map),
  total,
  ...query,
});
