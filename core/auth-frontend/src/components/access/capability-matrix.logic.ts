import {
  resolveCapabilityClosure,
  type CapabilityDefinition,
} from "@checkstack/common";
import {
  holdsCapability,
  type CapabilityCatalog,
  type CapabilityCatalogEntry,
} from "@checkstack/auth-common";
import { catalogToRegistry } from "../../lib/capability-registry";

/**
 * Why a matrix row cannot be toggled.
 *
 * - `required`: ticked because another ticked capability needs it. Untick that
 *   one first.
 * - `escalation`: not ticked and cannot be, because the signed-in admin does not
 *   hold it (or something it needs) and so may not hand it out.
 * - `not-public-safe`: guest role only; the capability exposes data to
 *   signed-in users only. (Normally filtered out of the matrix entirely.)
 * - `read-only`: a built-in preset is being viewed.
 */
export type RowLock =
  | { kind: "required"; requiredBy: { id: string; title: string }[] }
  | { kind: "escalation"; missing: { id: string; title: string }[] }
  | { kind: "not-public-safe" }
  | { kind: "read-only" };

export interface MatrixRow {
  capability: CapabilityCatalogEntry;
  /** Held by the role (selected directly or included through `requires`). */
  checked: boolean;
  /** Ticked only because something else needs it (not selected directly). */
  includedByRequires: boolean;
  lock?: RowLock;
  /** Admin-level capabilities carry a warning. */
  adminLevel: boolean;
}

export interface MatrixSection {
  pluginId: string;
  title: string;
  rows: MatrixRow[];
  checkedCount: number;
}

export interface MatrixInput {
  catalog: CapabilityCatalog;
  /** Capabilities ticked directly (before closing over `requires`). */
  selected: ReadonlySet<string>;
  /** What the role held when the editor opened (escalation never blocks keeping it). */
  initialEffective: ReadonlySet<string>;
  /**
   * The signed-in admin's effective rules (`*` allowed). `undefined` means
   * "unknown, do not lock anything" (rules still loading); the server enforces
   * the guard regardless.
   */
  held?: readonly string[];
  /** Guest role: only public-safe capabilities are listed. */
  guestOnly?: boolean;
  /** A built-in preset is viewed, nothing can change. */
  readOnly?: boolean;
  /** Case-insensitive filter on title, description and feature name. */
  search?: string;
}

/** Closure of one capability (itself included) as a set of ids. */
function closureSet({
  id,
  registry,
}: {
  id: string;
  registry: readonly CapabilityDefinition[];
}): Set<string> {
  return new Set(
    resolveCapabilityClosure({ ids: [id], registry }).capabilities.map(
      (capability) => capability.id,
    ),
  );
}

/** Everything the selection effectively holds: the selection closed over `requires`. */
export function effectiveOf({
  selected,
  catalog,
}: {
  selected: Iterable<string>;
  catalog: CapabilityCatalog;
}): Set<string> {
  const registry = catalogToRegistry({ catalog });
  return new Set(
    resolveCapabilityClosure({ ids: [...selected], registry }).capabilities.map(
      (capability) => capability.id,
    ),
  );
}

/**
 * Which selected capabilities (other than `id`) need `id`? Drives the "included
 * because X needs it" lock.
 */
export function requiredBySelected({
  id,
  selected,
  closures,
}: {
  id: string;
  selected: ReadonlySet<string>;
  closures: ReadonlyMap<string, ReadonlySet<string>>;
}): string[] {
  const needers: string[] = [];
  for (const other of selected) {
    if (other === id) continue;
    if (closures.get(other)?.has(id)) needers.push(other);
  }
  return needers.toSorted();
}

/**
 * Build the capability matrix: capabilities grouped by feature, each row with
 * its checked state and lock. PURE: the component only renders it.
 */
export function buildCapabilityMatrix({
  catalog,
  selected,
  initialEffective,
  held,
  guestOnly = false,
  readOnly = false,
  search = "",
}: MatrixInput): MatrixSection[] {
  const registry = catalogToRegistry({ catalog });
  const closures = new Map<string, Set<string>>(
    registry.map((capability) => [
      capability.id,
      closureSet({ id: capability.id, registry }),
    ]),
  );
  const titleOf = new Map(registry.map((c) => [c.id, c.title] as const));
  const effective = effectiveOf({ selected, catalog });

  const holdsCache = new Map<string, boolean>();
  const holds = (id: string): boolean => {
    if (held === undefined) return true;
    const cached = holdsCache.get(id);
    if (cached !== undefined) return cached;
    const result = holdsCapability({ held, capabilityId: id, registry });
    holdsCache.set(id, result);
    return result;
  };

  const needle = search.trim().toLowerCase();
  const sections: MatrixSection[] = [];
  for (const group of catalog.groups) {
    const rows: MatrixRow[] = [];
    for (const capability of group.capabilities) {
      if (guestOnly && !capability.publicSafe) continue;
      if (
        needle !== "" &&
        !`${capability.title} ${capability.description} ${group.title}`
          .toLowerCase()
          .includes(needle)
      ) {
        continue;
      }
      const checked = effective.has(capability.id);
      const needers = requiredBySelected({
        id: capability.id,
        selected,
        closures,
      });
      let lock: RowLock | undefined;
      if (readOnly) {
        lock = { kind: "read-only" };
      } else if (checked && needers.length > 0) {
        lock = {
          kind: "required",
          requiredBy: needers.map((id) => ({ id, title: titleOf.get(id) ?? id })),
        };
      } else if (!checked) {
        const missing = [...(closures.get(capability.id) ?? [])].filter(
          (id) => !initialEffective.has(id) && !holds(id),
        );
        if (missing.length > 0) {
          lock = {
            kind: "escalation",
            missing: missing.map((id) => ({ id, title: titleOf.get(id) ?? id })),
          };
        }
      }
      rows.push({
        capability,
        checked,
        includedByRequires: checked && !selected.has(capability.id),
        lock,
        adminLevel: capability.level === "admin",
      });
    }
    if (rows.length === 0) continue;
    sections.push({
      pluginId: group.pluginId,
      title: group.title,
      rows,
      checkedCount: rows.filter((row) => row.checked).length,
    });
  }
  return sections;
}

/**
 * Tick or untick one capability. Returns the NEW selection, or the same set
 * when the toggle is not allowed (locked rows never change, so a stale click
 * cannot get around a lock).
 */
export function toggleCapability({
  selected,
  row,
  on,
}: {
  selected: ReadonlySet<string>;
  row: MatrixRow;
  on: boolean;
}): ReadonlySet<string> {
  if (row.lock) return selected;
  const next = new Set(selected);
  if (on) next.add(row.capability.id);
  else next.delete(row.capability.id);
  return next;
}

/**
 * Tick or untick every unlocked row of a feature (the section header action).
 * Ticking skips locked rows (escalation, read-only); unticking skips rows other
 * capabilities still need.
 */
export function setSectionSelection({
  selected,
  section,
  on,
}: {
  selected: ReadonlySet<string>;
  section: MatrixSection;
  on: boolean;
}): ReadonlySet<string> {
  const next = new Set(selected);
  for (const row of section.rows) {
    if (row.lock) continue;
    if (on) next.add(row.capability.id);
    else next.delete(row.capability.id);
  }
  return next;
}

/** Whether every unlocked row of the section is already in the wanted state. */
export function sectionToggleState({
  section,
}: {
  section: MatrixSection;
}): "all" | "some" | "none" {
  const free = section.rows.filter((row) => !row.lock);
  if (free.length === 0) return "none";
  const on = free.filter((row) => row.checked).length;
  if (on === 0) return "none";
  return on === free.length ? "all" : "some";
}

/** Count the headline numbers of a matrix. */
export function matrixTotals({
  sections,
}: {
  sections: readonly MatrixSection[];
}): { checked: number; total: number; adminLevel: number } {
  let checked = 0;
  let total = 0;
  let adminLevel = 0;
  for (const section of sections) {
    for (const row of section.rows) {
      total += 1;
      if (row.checked) {
        checked += 1;
        if (row.adminLevel) adminLevel += 1;
      }
    }
  }
  return { checked, total, adminLevel };
}

/** Human sentence for a lock, shown as the row's reason. */
export function describeLock({ lock }: { lock: RowLock }): string {
  switch (lock.kind) {
    case "required": {
      return `Included because ${joinTitles({ titles: lock.requiredBy.map((r) => r.title) })} ${lock.requiredBy.length === 1 ? "needs" : "need"} it.`;
    }
    case "escalation": {
      return `You cannot grant this: you do not hold ${joinTitles({ titles: lock.missing.map((m) => m.title) })} yourself.`;
    }
    case "not-public-safe": {
      return "Guests cannot hold this: it shows data to signed-in people only.";
    }
    case "read-only": {
      return "Built-in roles cannot be changed. Duplicate it as a custom role to edit.";
    }
  }
}

function joinTitles({ titles }: { titles: readonly string[] }): string {
  if (titles.length <= 2) return titles.map((t) => `"${t}"`).join(" and ");
  return `"${titles[0]}", "${titles[1]}" and ${titles.length - 2} more`;
}
