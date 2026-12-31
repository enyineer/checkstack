import { countLabel } from "@checkstack/common";
import type { StatusOrNeutral } from "@checkstack/common";
import type {
  SecretReference,
  SecretRotationStatus,
  SecretUsage,
} from "@checkstack/secrets-common";

/**
 * Pure helpers behind Settings > Secrets: usage grouping, filter chips,
 * the replacement state and the delete-conflict summary. No React, no queries.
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

/** How many names the list's Used by cell shows before "+N more". */
export const USED_BY_VISIBLE_NAMES = 2;

/** The Used by cell: the first few names, how many more, and everything. */
export interface UsedByNames {
  /** Names shown inline (in a stable order). */
  visible: string[];
  /** How many further names the "+N more" chip stands for. */
  more: number;
  /** Every referencing object, for the popover (sorted by kind, then name). */
  all: SecretReference[];
}

/**
 * Name the referencing objects of one secret ("API probe, DB check +2 more").
 * Works from the already grouped usage, so the whole list costs the one
 * `getSecretUsage` call. An object that uses the secret in several fields
 * counts once.
 */
export function usedByNames({
  entry,
  maxVisible = USED_BY_VISIBLE_NAMES,
}: {
  entry: SecretUsageEntry;
  maxVisible?: number;
}): UsedByNames {
  const seen = new Set<string>();
  const all: SecretReference[] = [];
  for (const reference of entry.references) {
    const key = `${reference.objectType}:${reference.objectId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    all.push(reference);
  }
  all.sort(
    (a, b) =>
      a.kindLabel.localeCompare(b.kindLabel) ||
      a.objectName.localeCompare(b.objectName),
  );
  const limit = Math.max(0, maxVisible);
  return {
    visible: all.slice(0, limit).map((r) => r.objectName),
    more: Math.max(0, all.length - limit),
    all,
  };
}

/**
 * Whether a reference href is an in-app path (SPA navigation) rather than an
 * external or protocol-relative URL (a normal anchor).
 */
export function isInternalHref({ href }: { href: string }): boolean {
  return href.startsWith("/") && !href.startsWith("//");
}

/** How often the value should be replaced ("Replace every 30 days"). */
export function rotationPolicyLine({
  rotateEveryDays,
}: {
  rotateEveryDays: number | null;
}): string {
  if (rotateEveryDays === null) return "No schedule";
  return rotateEveryDays === 1
    ? "Replace every day"
    : `Replace every ${countLabel({ count: rotateEveryDays, singular: "day" })}`;
}

/** Group every reference of one secret by kind, for the detail page. */
export function groupReferencesByKind({
  references,
}: {
  references: readonly SecretReference[];
}): { kindLabel: string; references: SecretReference[] }[] {
  const byKind = new Map<string, SecretReference[]>();
  for (const reference of references) {
    const list = byKind.get(reference.kindLabel) ?? [];
    list.push(reference);
    byKind.set(reference.kindLabel, list);
  }
  return [...byKind.entries()]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([kindLabel, list]) => ({
      kindLabel,
      references: list.toSorted((a, b) =>
        a.objectName.localeCompare(b.objectName),
      ),
    }));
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

/** Whether the value is due to be replaced: a word plus its status kind. */
export function rotationDisplay({
  status,
  nextRotationAt,
  now,
}: {
  status: SecretRotationStatus;
  nextRotationAt: Date | null;
  now: Date;
}): { label: string; status: StatusOrNeutral } {
  switch (status) {
    case "none": {
      return { label: "No schedule", status: "neutral" };
    }
    case "unknown": {
      return { label: "Never replaced", status: "nodata" };
    }
    case "overdue": {
      return { label: "Overdue", status: "down" };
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
        label: days === undefined ? "Due" : `Due in ${countLabel({ count: days, singular: "day" })}`,
        status: "degraded",
      };
    }
    case "ok": {
      return { label: "Up to date", status: "up" };
    }
  }
}

/** Parse the "Replace every (days)" input; empty means no schedule. */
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
