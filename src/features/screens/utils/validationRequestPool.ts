const HTTP_CONCURRENCY = 8;

/** Keep submission and status lookups bounded even when a workspace has many programs. */
export async function settleValidationRequests<T, R>(
  items: T[],
  request: (item: T) => Promise<R>,
  cancelled = () => false,
): Promise<PromiseSettledResult<R>[]> {
  let cursor = 0;
  const results: PromiseSettledResult<R>[] = [];
  const consume = async () => {
    while (cursor < items.length && !cancelled()) {
      const index = cursor++;
      try {
        results[index] = { status: 'fulfilled', value: await request(items[index]) };
      } catch (reason) {
        results[index] = { status: 'rejected', reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(items.length, HTTP_CONCURRENCY) }, consume));
  return results;
}
