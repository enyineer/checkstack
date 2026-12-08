import type {
  SecretReference,
  SecretRotationStatus,
  SecretUsage,
} from "@checkstack/secrets-common";

/**
 * Pure helpers behind Settings > Secrets: usage grouping, filter chips,
 * rotation display and the delete-conflict summary. No React, no queries.
 */

/** Everything the page knows about where one secret is used. */
export interface SecretUsageEntry {
  /** References in objects the caller may read. */
  references: SecretReference[];
  /** References in objects the caller may NOT read (counted, never named). */
  hidden: number;
}

const EMPTY_USAGE: SecretUsageEntry = { references: [], hidden: 0 };

/** Group a `getSecretUsage` result by secret name. */
export function groupUsageBySecret({
  usage,
}: {
  usage: SecretUsage | undefined;
}): Map<string, SecretUsageEntry> {
  const map = new Map<string, SecretUsageEntry>();
  if (!usage) return map;
  for (const reference of usage.references) {
    const entry = map.get(reference.secretName) ?? {
      references: [],
      hidden: 0,
    };
    entry.references.push(reference);
    map.set(reference.secretName, entry);
  }
  for (const [name, hidden] of Object.entries(usage.hiddenCounts)) {
    if (hidden <= 0) continue;
    const entry = map.get(name) ?? { references: [], hidden: 0 };
    entry.hidden += hidden;
    map.set(name, entry);
  }
  return map;
}

/** The usage of one secret (empty when unused). */
export function usageFor({
  grouped,
  name,
}: {
  grouped: Map<string, SecretUsageEntry>;
  name: string;
}): SecretUsageEntry {
  return grouped.get(name) ?? EMPTY_USAGE;
}

/**
 * Whether a secret counts as "not used". A secret referenced only by objects
 * the caller cannot see is still in use, and so is any secret while a usage
 * source could not be read (we cannot prove it unused).
 */
export function isUnused({
  entry,
  inaccessibleSources,
}: {
  entry: SecretUsageEntry;
  inaccessibleSources: readonly string[];
}): boolean {
  return (
    entry.references.length === 0 &&
    entry.hidden === 0 &&
    inaccessibleSources.length === 0
  );
}

/** One "Used by" chip: a kind of referencing object and how many there are. */
export interface UsedByChip {
  sourceId: string;
  label: string;
  count: number;
}

/** "Check" -> "checks" (count-aware, lower-case after the number). */
function pluralize({ label, count }: { label: string; count: number }) {
  // Lower-case a leading capital ("Check" -> "check") but keep brand casing
  // ("GitOps provider" stays as written).
  const lower = /^[A-Z][a-z]*(\s|$)/.test(label)
    ? label.charAt(0).toLowerCase() + label.slice(1)
    : label;
  if (count === 1) return lower;
  return lower.endsWith("s") ? lower : `${lower}s`;
}

/** Per-kind chips for one secret, e.g. "2 checks", "1 automation". */
export function usedByChips({
  entry,
}: {
  entry: SecretUsageEntry;
}): UsedByChip[] {
  const bySource = new Map<string, UsedByChip>();
  for (const reference of entry.references) {
    const chip = bySource.get(reference.sourceId) ?? {
      sourceId: reference.sourceId,
      label: reference.kindLabel,
      count: 0,
    };
    chip.count += 1;
    bySource.set(reference.sourceId, chip);
  }
  return [...bySource.values()]
    .map((chip) => ({
      ...chip,
      label: `${chip.count} ${pluralize({ label: chip.label, count: chip.count })}`,
    }))
    .toSorted((a, b) => b.count - a.count || a.sourceId.localeCompare(b.sourceId));
}

/** Text for references the caller cannot see, or undefined when none. */
export function hiddenUsageLabel({ hidden }: { hidden: number }) {
  if (hidden <= 0) return;
  return hidden === 1
    ? "used by 1 item you cannot see"
    : `used by ${hidden} items you cannot see`;
}

/** The list filters. `used-by:<sourceId>` narrows to one referencing kind. */
export type SecretFilter = "all" | "due" | "unused" | `used-by:${string}`;

/** One filter chip: its id, label and how many secrets it would show. */
export interface FilterOption {
  id: SecretFilter;
  label: string;
  count: number;
}

/**
 * Filter chips offered above the list, each with the number of secrets it
 * matches. Kinds come from the live usage; counts are computed from the
 * already loaded list (no extra queries) and ignore the free-text query so
 * the chips stay stable while typing.
 */
export function filterOptions({
  usage,
  secrets,
  grouped,
  inaccessibleSources,
}: {
  usage: SecretUsage | undefined;
  secrets: readonly FilterableSecret[];
  grouped: Map<string, SecretUsageEntry>;
  inaccessibleSources: readonly string[];
}): FilterOption[] {
  const kinds = new Map<string, string>();
  for (const reference of usage?.references ?? []) {
    if (!kinds.has(reference.sourceId)) {
      kinds.set(reference.sourceId, reference.kindLabel);
    }
  }
  const chips: { id: SecretFilter; label: string }[] = [
    { id: "all", label: "All" },
    ...[...kinds.entries()]
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([sourceId, label]) => ({
        id: `used-by:${sourceId}` as SecretFilter,
        label: `Used by ${pluralize({ label, count: 2 })}`,
      })),
    { id: "due", label: "Due or overdue" },
    { id: "unused", label: "Not used" },
  ];
  return chips.map((chip) => ({
    ...chip,
    count: filterSecrets({
      secrets,
      grouped,
      inaccessibleSources,
      filter: chip.id,
    }).length,
  }));
}

/** Read the initial filter from the URL (`?usedBy=gitops`, `?filter=due`). */
export function filterFromSearch({
  search,
}: {
  search: URLSearchParams;
}): SecretFilter {
  const usedBy = search.get("usedBy");
  if (usedBy) return `used-by:${usedBy}`;
  const filter = search.get("filter");
  if (filter === "due" || filter === "unused") return filter;
  return "all";
}

/** Minimal secret shape the filter needs. */
export interface FilterableSecret {
  name: string;
  rotationStatus: SecretRotationStatus;
}

/** Apply a filter (and a free-text name query) to the list. */
export function filterSecrets<T extends FilterableSecret>({
  secrets,
  grouped,
  inaccessibleSources,
  filter,
  query = "",
}: {
  secrets: readonly T[];
  grouped: Map<string, SecretUsageEntry>;
  inaccessibleSources: readonly string[];
  filter: SecretFilter;
  query?: string;
}): T[] {
  const needle = query.trim().toLowerCase();
  return secrets.filter((secret) => {
    if (needle !== "" && !secret.name.toLowerCase().includes(needle)) {
      return false;
    }
    const entry = usageFor({ grouped, name: secret.name });
    if (filter === "all") return true;
    if (filter === "due") {
      return (
        secret.rotationStatus === "due" || secret.rotationStatus === "overdue"
      );
    }
    if (filter === "unused") return isUnused({ entry, inaccessibleSources });
    const sourceId = filter.slice("used-by:".length);
    return entry.references.some((r) => r.sourceId === sourceId);
  });
}

/** Rotation state as a pill: label plus status tone. */
export function rotationDisplay({
  status,
  nextRotationAt,
  now,
}: {
  status: SecretRotationStatus;
  nextRotationAt: Date | null;
  now: Date;
}): { label: string; tone: "ok" | "warn" | "down" | "unknown" | "neutral" } {
  switch (status) {
    case "none": {
      return { label: "No policy", tone: "neutral" };
    }
    case "unknown": {
      return { label: "Never rotated", tone: "unknown" };
    }
    case "overdue": {
      return { label: "Overdue", tone: "down" };
    }
    case "due": {
      const days =
        nextRotationAt === null
          ? undefined
          : Math.max(
              0,
              Math.ceil((nextRotationAt.getTime() - now.getTime()) / 86_400_000),
            );
      return {
        label: days === undefined ? "Due" : `Due in ${days}d`,
        tone: "warn",
      };
    }
    case "ok": {
      return { label: "Rotated", tone: "ok" };
    }
  }
}

/** Parse the "rotate every" input; empty means no policy. */
export function parseRotateEveryDays({
  text,
}: {
  text: string;
}): { ok: true; value: number | null } | { ok: false; message: string } {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: true, value: null };
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 1 || value > 3650) {
    return {
      ok: false,
      message: "Enter a whole number of days between 1 and 3650, or leave it empty.",
    };
  }
  return { ok: true, value };
}

/** Whether an RPC error is the "still in use" delete conflict. */
export function isDeleteConflict({ error }: { error: unknown }): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "CONFLICT"
  );
}
