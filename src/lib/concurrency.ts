/**
 * Runs `worker` over `items` with at most `limit` in flight at once, preserving result order.
 *
 * Used by the external refresh so a slow feed delays only the sources sharing its slot instead
 * of every source after it.
 */
export const mapWithConcurrency = async <T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> => {
  if (items.length === 0) return [];

  const results = new Array<R>(items.length);
  const runners = Math.max(1, Math.min(limit, items.length));
  let next = 0;
  let failure: unknown;

  const run = async (): Promise<void> => {
    while (failure === undefined) {
      const index = next;
      next += 1;
      if (index >= items.length) return;

      try {
        results[index] = await worker(items[index] as T, index);
      } catch (error) {
        failure = error;
        return;
      }
    }
  };

  await Promise.all(Array.from({ length: runners }, run));
  if (failure !== undefined) throw failure;

  return results;
};
