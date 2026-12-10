export type PageQuery = { page: number; pageSize: number };

export type Page<T> = { items: T[]; total: number };

export const skipTake = ({ page, pageSize }: PageQuery) => ({
  skip: (page - 1) * pageSize,
  take: pageSize,
});

export function paginate<T>(items: readonly T[], query: PageQuery): Page<T> {
  const { skip, take } = skipTake(query);
  return { items: items.slice(skip, skip + take), total: items.length };
}
