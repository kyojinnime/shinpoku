export function nowIso(): string {
  return new Date().toISOString();
}

export function newId(): string {
  return crypto.randomUUID();
}

export function firstRow<T>(
  db: D1Database,
  query: string,
  ...params: unknown[]
): Promise<T | null> {
  return db
    .prepare(query)
    .bind(...params)
    .first<T>();
}

export async function allRows<T>(
  db: D1Database,
  query: string,
  ...params: unknown[]
): Promise<T[]> {
  const result = await db
    .prepare(query)
    .bind(...params)
    .all<T>();
  return result.results ?? [];
}

export function runQuery(
  db: D1Database,
  query: string,
  ...params: unknown[]
): Promise<D1Result> {
  return db
    .prepare(query)
    .bind(...params)
    .run();
}
