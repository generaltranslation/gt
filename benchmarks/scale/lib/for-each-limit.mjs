export async function forEachLimit(items, limit, fn) {
  const list = [...items];
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < list.length) {
      try {
        await fn(list[next++]);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, list.length) }, worker)
  );
}
