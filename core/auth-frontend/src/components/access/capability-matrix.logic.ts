import {
  resolveCapabilityClosure,
  type CapabilityDefinition,
  type CapabilityLevel,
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
  /** The heading, unique in the catalog. */
  title: string;
  rows: MatrixRow[];
  checkedCount: number;
  /** Every row of the group, also those a search hides. */
  total: number;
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

  const sections: MatrixSection[] = [];
  for (const group of catalog.groups) {
    const rows: MatrixRow[] = [];
    for (const capability of group.capabilities) {
      if (guestOnly && !capability.publicSafe) continue;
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
      title: group.title,
      rows,
      checkedCount: rows.filter((row) => row.checked).length,
      total: rows.length,
    });
  }
  // Ordered by the title people read, not by the owning plugin's id.
  return sections.toSorted((a, b) => a.title.localeCompare(b.title));
}

/** The levels in words, weakest first. The matrix explains them once. */
export const CAPABILITY_LEVELS: ReadonlyArray<{
  level: CapabilityLevel;
  label: string;
  meaning: string;
}> = [
  { level: "view", label: "See", meaning: "Look at things, change nothing." },
  { level: "operate", label: "Edit", meaning: "Work with what is there: acknowledge, pause, run." },
  { level: "edit", label: "Manage", meaning: "Create, change and delete things." },
  { level: "admin", label: "Administer", meaning: "Change settings for everyone." },
];

export function capabilityLevelLabel({ level }: { level: CapabilityLevel }): string {
  return CAPABILITY_LEVELS.find((entry) => entry.level === level)?.label ?? level;
}

/** The sections and rows a search and "Selected only" leave. */
export function visibleSections({
  sections,
  search,
  selectedOnly,
}: {
  sections: readonly MatrixSection[];
  search: string;
  selectedOnly: boolean;
}): MatrixSection[] {
  const needle = search.trim().toLowerCase();
  return sections
    .map((section) => ({
      ...section,
      rows: section.rows.filter(
        (row) =>
          (!selectedOnly || row.checked) &&
          `${row.capability.title} ${row.capability.description} ${section.title}`
            .toLowerCase()
            .includes(needle),
      ),
    }))
    .filter((section) => section.rows.length > 0);
}

/** "6 selected, 1 with administrator rights". */
export function selectionText({ held, adminLevel }: { held: number; adminLevel: number }): string {
  return `${held} selected${adminLevel > 0 ? `, ${adminLevel} with administrator rights` : ""}`;
}

/** {@link selectionText} of a whole matrix. */
export function matrixTotals({ sections }: { sections: readonly MatrixSection[] }): string {
  const checked = sections.flatMap((section) => section.rows).filter((row) => row.checked);
  return selectionText({
    held: checked.length,
    adminLevel: checked.filter((row) => row.adminLevel).length,
  });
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

/** Human sentence for a lock, shown as the row's reason. */
export function describeLock({ lock }: { lock: RowLock }): string {
  switch (lock.kind) {
    case "required": {
      return `Included because ${joinTitles({ titles: lock.requiredBy.map((r) => r.title) })} ${lock.requiredBy.length === 1 ? "needs" : "need"} it.`;
    }
    case "escalation": {
      return `You cannot give this to others, because you do not have ${joinTitles({ titles: lock.missing.map((m) => m.title) })} yourself.`;
    }
    case "not-public-safe": {
      return "Only people who are signed in may have this.";
    }
    case "read-only": {
      return "Built-in roles cannot be changed.";
    }
  }
}

function joinTitles({ titles }: { titles: readonly string[] }): string {
  if (titles.length <= 2) return titles.map((t) => `"${t}"`).join(" and ");
  return `"${titles[0]}", "${titles[1]}" and ${titles.length - 2} more`;
}
