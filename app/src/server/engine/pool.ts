/** Runs `fn` over `items` with at most `limit` in flight; starts nothing new once `signal` aborts. */
export async function runWithLimit<T>(
  items: T[],
  limit: number,
  signal: AbortSignal,
  fn: (t: T) => Promise<void>,
): Promise<void> {
  const queue = [...items];
  const worker = async (): Promise<void> => {
    for (;;) {
      if (signal.aborted) return;
      const item = queue.shift();
      if (item === undefined) return;
      await fn(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, worker));
}
