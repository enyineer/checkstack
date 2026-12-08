import { WALL_LINK_SYSTEM_PAGE_SIZE } from "@checkstack/triage-common";

/** Systems per picker page (the contract's default). */
export const SYSTEM_PICKER_PAGE_SIZE = WALL_LINK_SYSTEM_PAGE_SIZE;

/** PURE: the offset of a page. */
export function pageOffset({ page }: { page: number }): number {
  return Math.max(0, page) * SYSTEM_PICKER_PAGE_SIZE;
}

/** PURE: "1-25 of 130", "0 results" for an empty page. */
export function pickerRangeLabel({
  offset,
  shown,
  total,
}: {
  offset: number;
  shown: number;
  total: number;
}): string {
  if (total === 0 || shown === 0) return "0 results";
  return `${offset + 1}-${offset + shown} of ${total}`;
}

/** PURE: toggle one id in a selection, keeping the order the user picked in. */
export function toggleSelection({
  selectedIds,
  id,
  on,
}: {
  selectedIds: readonly string[];
  id: string;
  on: boolean;
}): string[] {
  const without = selectedIds.filter((existing) => existing !== id);
  return on ? [...without, id] : without;
}

/**
 * PURE: remember the names of every system the user has seen, so a picked
 * system keeps its name after a later search no longer lists it.
 */
export function rememberNames({
  known,
  systems,
}: {
  known: ReadonlyMap<string, string>;
  systems: ReadonlyArray<{ id: string; name: string }>;
}): Map<string, string> {
  const next = new Map(known);
  for (const system of systems) next.set(system.id, system.name);
  return next;
}
