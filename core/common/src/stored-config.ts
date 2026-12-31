import { z } from "zod";

/**
 * Tolerant read of a STORED config.
 *
 * Bounds (`.max`, `.min`, ranges, string formats / regexes) are tightened
 * between releases (the 1.0 sweep added many). A config saved by an older
 * release may violate a new bound, and a hard `schema.parse` on read would
 * then throw and take the feature down (e.g. an LDAP strategy that fails to
 * load locks users out). A bound therefore applies to NEW values only: a READ
 * keeps the stored value, and a SAVE accepts a value that is still the stored
 * one ({@link parseConfigUpdate}). Nobody has to edit a setting because of an
 * upgrade.
 *
 * Only bound-type issues are tolerated. Any other issue (wrong type, missing
 * required field, unknown enum value, failed cross-field refinement) is a real
 * incompatibility and still throws the original `ZodError`.
 */

/** Zod issue codes that describe a limit on an otherwise well-typed value. */
const BOUND_ISSUE_CODES = new Set<string>([
  "too_big",
  "too_small",
  "invalid_format",
]);

const MAX_REPAIR_PASSES = 3;

type PathKey = PropertyKey;

export interface ParseStoredConfigOptions<T> {
  schema: z.ZodType<T>;
  /** The stored (already migrated and decrypted) value. */
  data: unknown;
  /**
   * Called ONCE when the stored value was accepted despite violating bounds.
   * `paths` are dot-joined field paths (`"servers.0.url"`, `""` for the root).
   */
  onBoundViolation?: (args: { paths: string[] }) => void;
}

export function formatIssuePath({
  path,
}: {
  path: readonly PathKey[];
}): string {
  return path.map(String).join(".");
}

function isContainer(value: unknown): value is Record<PathKey, unknown> {
  return typeof value === "object" && value !== null;
}

function getAt({
  root,
  path,
}: {
  root: unknown;
  path: readonly PathKey[];
}): { found: boolean; value?: unknown } {
  let current: unknown = root;
  for (const key of path) {
    if (!isContainer(current) || !(key in current)) return { found: false };
    current = current[key];
  }
  return { found: true, value: current };
}

function setAt({
  root,
  path,
  value,
}: {
  root: unknown;
  path: readonly PathKey[];
  value: unknown;
}): void {
  let current: unknown = root;
  for (const key of path.slice(0, -1)) {
    if (!isContainer(current)) return;
    current = current[key];
  }
  const last = path.at(-1);
  if (last === undefined || !isContainer(current)) return;
  current[last] = value;
}

function deleteAt({
  root,
  path,
}: {
  root: unknown;
  path: readonly PathKey[];
}): void {
  let current: unknown = root;
  for (const key of path.slice(0, -1)) {
    if (!isContainer(current)) return;
    current = current[key];
  }
  const last = path.at(-1);
  if (last === undefined || !isContainer(current)) return;
  if (Array.isArray(current)) {
    // Keep indices stable for the remaining issue paths: blank, don't splice.
    current[Number(last)] = undefined;
  } else {
    delete current[last];
  }
}

/**
 * A value that satisfies the violated bound, so the REST of the config can be
 * parsed (defaults, transforms). `ok: false` when no safe stand-in exists.
 */
function boundedStandIn({
  value,
  issue,
}: {
  value: unknown;
  issue: z.core.$ZodIssue;
}): { ok: true; value: unknown } | { ok: false } {
  if (isIntegerIssue(issue) && typeof value === "number") {
    return { ok: true, value: Math.round(value) };
  }
  if (issue.code === "too_big") {
    const maximum = Number(issue.maximum);
    if (!Number.isFinite(maximum)) return { ok: false };
    if (typeof value === "string" || Array.isArray(value)) {
      return { ok: true, value: value.slice(0, maximum) };
    }
    if (typeof value === "number") {
      return { ok: true, value: issue.inclusive ? maximum : maximum - 1 };
    }
  }
  if (issue.code === "too_small") {
    const minimum = Number(issue.minimum);
    if (!Number.isFinite(minimum)) return { ok: false };
    if (typeof value === "number") {
      return { ok: true, value: issue.inclusive ? minimum : minimum + 1 };
    }
    if (typeof value === "string") {
      return { ok: true, value: value.padEnd(minimum, "x") };
    }
  }
  return { ok: false };
}

/** A number field that became an integer: the stored fraction is a bound issue too. */
function isIntegerIssue(issue: z.core.$ZodIssue): boolean {
  return issue.code === "invalid_type" && issue.expected === "int";
}

function isBoundIssue(issue: z.core.$ZodIssue): boolean {
  return BOUND_ISSUE_CODES.has(issue.code) || isIntegerIssue(issue);
}

function allBounds({
  issues,
}: {
  issues: readonly z.core.$ZodIssue[];
}): boolean {
  return issues.every((issue) => isBoundIssue(issue));
}

/**
 * Parse a stored config. Returns the schema-validated value, or, when the only
 * problems are bound violations, the value with defaults/transforms applied
 * everywhere else and the offending fields kept as stored.
 *
 * @throws ZodError when any non-bound issue exists.
 */
export function parseStoredConfig<T>({
  schema,
  data,
  onBoundViolation,
}: ParseStoredConfigOptions<T>): T {
  const first = schema.safeParse(data);
  if (first.success) return first.data;

  const original = first.error;
  if (!allBounds({ issues: original.issues })) throw original;

  // Raw stored values to restore, keyed by dot path.
  const violations = new Map<string, { path: PathKey[]; raw: unknown }>();
  const working: unknown = structuredClone(data);
  let issues: readonly z.core.$ZodIssue[] = original.issues;

  for (let pass = 0; pass < MAX_REPAIR_PASSES; pass += 1) {
    for (const issue of issues) {
      const path = [...issue.path];
      const key = formatIssuePath({ path });
      if (!violations.has(key)) {
        const { found, value } = getAt({ root: data, path });
        violations.set(key, { path, raw: found ? value : undefined });
      }
      if (path.length === 0) continue;
      const current = getAt({ root: working, path });
      const standIn = boundedStandIn({ value: current.value, issue });
      if (standIn.ok) setAt({ root: working, path, value: standIn.value });
      else deleteAt({ root: working, path });
    }

    // A root-level violation cannot be repaired around: keep the stored value.
    if (violations.has("")) break;

    const next = schema.safeParse(working);
    if (next.success) {
      const output: unknown = next.data;
      for (const { path, raw } of violations.values()) {
        setAt({ root: output, path, value: raw });
      }
      onBoundViolation?.({ paths: [...violations.keys()] });
      return output as T;
    }
    if (!allBounds({ issues: next.error.issues })) {
      // Removing a field that has no stand-in surfaces "required" at that
      // path. That is expected, not a real incompatibility: keep stored data.
      const known = new Set(violations.keys());
      const onlyKnown = next.error.issues.every((i) =>
        known.has(formatIssuePath({ path: i.path })),
      );
      if (onlyKnown) break;
      throw original;
    }
    issues = next.error.issues;
  }

  // Defaults could not be applied around the violating fields; the stored
  // value is still usable as-is.
  onBoundViolation?.({ paths: [...violations.keys()] });
  return data as T;
}

/** Structural equality of two JSON values. */
function isSameJson(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!isContainer(a) || !isContainer(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  const keysOfA = Object.keys(a).filter((key) => a[key] !== undefined);
  const keysOfB = Object.keys(b).filter((key) => b[key] !== undefined);
  return (
    keysOfA.length === keysOfB.length && keysOfA.every((key) => isSameJson(a[key], b[key]))
  );
}

/** Every stored value at `path`, where a list index matches ANY item (lists get reordered). */
function storedCandidates({
  stored,
  path,
}: {
  stored: unknown;
  path: readonly PathKey[];
}): unknown[] {
  let current: unknown[] = [stored];
  for (const key of path) {
    current = current.flatMap((node): unknown[] => {
      if (Array.isArray(node)) return node;
      return isContainer(node) && key in node ? [node[key]] : [];
    });
  }
  return current;
}

/**
 * Whether the value at `path` of an edited config is what is already stored
 * there: the same value, or a list that did not grow. Such a value may stay
 * above a limit that was tightened after it was saved.
 */
export function isUnchangedStoredValue({
  data,
  stored,
  path,
}: {
  data: unknown;
  stored: unknown;
  path: readonly PathKey[];
}): boolean {
  if (stored === undefined || stored === null) return false;
  const { found, value } = getAt({ root: data, path });
  if (!found) return false;
  return storedCandidates({ stored, path }).some(
    (candidate) =>
      isSameJson(candidate, value) ||
      (Array.isArray(candidate) && Array.isArray(value) && value.length <= candidate.length),
  );
}

/**
 * Validate an EDIT of a stored config. Identical to `schema.parse`, except that
 * a field which still holds its stored value may exceed a limit (see
 * {@link parseStoredConfig}): saving an old config with one changed field must
 * not be refused because of another field nobody touched. A NEW value above a
 * limit is rejected, and only those problems are reported.
 *
 * @throws ZodError with the issues the edit introduced.
 */
export function parseConfigUpdate<T>({
  schema,
  data,
  stored,
}: {
  schema: z.ZodType<T>;
  /** The config to save. */
  data: unknown;
  /** What is stored now (already migrated); undefined for a new config. */
  stored: unknown;
}): T {
  const first = schema.safeParse(data);
  if (first.success) return first.data;
  const introduced = first.error.issues.filter(
    (issue) =>
      !isBoundIssue(issue) || !isUnchangedStoredValue({ data, stored, path: issue.path }),
  );
  if (introduced.length > 0) throw new z.ZodError(introduced);
  return parseStoredConfig({ schema, data });
}
