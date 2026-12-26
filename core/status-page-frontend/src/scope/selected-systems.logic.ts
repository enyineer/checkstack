import type { StatusPageBlock } from "@checkstack/status-page-common";

const asStrings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string")
    : [];

/**
 * Every system id the page's blocks already reference (systemIds, excluded
 * ids, a single systemId, per-item systemIds). The builder keeps these in its
 * pickers even when the caller cannot manage the system, so an existing choice
 * stays visible and removable instead of silently vanishing.
 */
export function selectedSystemIds({
  blocks,
}: {
  blocks: ReadonlyArray<Pick<StatusPageBlock, "config">>;
}): string[] {
  const ids = new Set<string>();
  for (const block of blocks) {
    const config = (block.config ?? {}) as Record<string, unknown>;
    for (const id of asStrings(config.systemIds)) ids.add(id);
    for (const id of asStrings(config.excludedSystemIds)) ids.add(id);
    if (typeof config.systemId === "string" && config.systemId !== "") {
      ids.add(config.systemId);
    }
    if (Array.isArray(config.items)) {
      for (const item of config.items) {
        const id = (item as { systemId?: unknown } | null)?.systemId;
        if (typeof id === "string" && id !== "") ids.add(id);
      }
    }
  }
  return [...ids];
}
