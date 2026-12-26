/**
 * Split `ids` into consecutive chunks of at most `size`. Instance-scope widgets
 * resolve over up to `INSTANCE_SYSTEM_CAP` systems while the domain bulk
 * procedures cap their `systemIds` input, so a widget reads in a handful of
 * set-based calls (never one per system).
 */
export function chunkIds({
  ids,
  size,
}: {
  ids: readonly string[];
  size: number;
}): string[][] {
  const chunks: string[][] = [];
  for (let index = 0; index < ids.length; index += size) {
    chunks.push(ids.slice(index, index + size));
  }
  return chunks;
}
