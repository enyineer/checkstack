/**
 * Comparison and diagnostics for the context a slot hands its fillers. Kept
 * free of React so the rules are unit-testable; `ExtensionSlot` wires them in.
 */
import type { SlotDefinition } from "./slots";

type Context = Record<string, unknown> | undefined;

/**
 * Shallow equality over a slot context's OWN enumerable values: same key set,
 * `Object.is`-equal values. Slot call sites build the context object inline
 * (`context={{ systemId, ... }}`), so object identity changes every parent
 * render even when nothing meaningful did - comparing the VALUES lets the
 * memoized extension renderer bail out.
 */
export function slotContextEquals(a: Context, b: Context): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const aKeys = Object.keys(a);
  if (aKeys.length !== Object.keys(b).length) return false;
  return aKeys.every(
    (key) => Object.hasOwn(b, key) && Object.is(a[key], b[key]),
  );
}

/**
 * Whether two renders of a slot hand the fillers the same context. A slot that
 * declares a `contextKey` (per-row slots) compares only the key entries, so a
 * rebuilt record object for the same row does not re-render every filler; any
 * other slot compares all context values shallowly ({@link slotContextEquals}).
 */
export function slotContextUnchanged({
  slot,
  prev,
  next,
}: {
  slot: Pick<SlotDefinition<never, unknown>, "contextKey">;
  prev: Context;
  next: Context;
}): boolean {
  if (prev === next) return true;
  const contextKey = slot.contextKey as
    | ((context: Context) => readonly unknown[])
    | undefined;
  if (!contextKey || !prev || !next) return slotContextEquals(prev, next);
  const prevKey = contextKey(prev);
  const nextKey = contextKey(next);
  return (
    prevKey.length === nextKey.length &&
    prevKey.every((entry, index) => Object.is(entry, nextKey[index]))
  );
}

function isObjectLike(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

function deepEqual(a: unknown, b: unknown, depth = 0): boolean {
  if (Object.is(a, b)) return true;
  if (!isObjectLike(a) || !isObjectLike(b) || depth > 6) return false;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const aKeys = Object.keys(a);
  if (aKeys.length !== Object.keys(b).length) return false;
  return aKeys.every(
    (key) =>
      Object.hasOwn(b, key) &&
      deepEqual(
        (a as Record<string, unknown>)[key],
        (b as Record<string, unknown>)[key],
        depth + 1,
      ),
  );
}

/**
 * Keys whose value was rebuilt between two renders without changing: a
 * non-primitive (object or array) that is not `Object.is`-equal to the last one
 * but is deeply equal to it. That is the signature of an inline `[...]` / `{...}`
 * in a render, and it defeats the shallow bail-out of `ExtensionSlot`. Functions
 * are skipped (two closures are never deeply equal).
 */
export function findUnstableContextKeys({
  prev,
  next,
}: {
  prev: Context;
  next: Context;
}): string[] {
  if (!prev || !next) return [];
  return Object.keys(next).filter((key) => {
    const before = prev[key];
    const after = next[key];
    return (
      isObjectLike(before) &&
      isObjectLike(after) &&
      !Object.is(before, after) &&
      deepEqual(before, after)
    );
  });
}

/** @perCopy Only keeps the development warning to one per slot. */
const warnedSlots = new Set<string>();

/** Whether this build is a development build (false in production bundles). */
function isDevelopment(): boolean {
  try {
    // Bundlers replace `process.env.NODE_ENV` with a literal; where it stays
    // unreplaced and `process` does not exist, the throw is swallowed.
    return process.env.NODE_ENV !== "production";
  } catch {
    return false;
  }
}

/**
 * In development, warn ONCE per slot when a context value is rebuilt on every
 * render. A no-op in production and for slots that declare a `contextKey`.
 */
export function warnOnUnstableSlotContext({
  slot,
  prev,
  next,
}: {
  slot: Pick<SlotDefinition<never, unknown>, "id" | "contextKey">;
  prev: Context;
  next: Context;
}): void {
  if (slot.contextKey || warnedSlots.has(slot.id) || !isDevelopment()) return;
  const keys = findUnstableContextKeys({ prev, next });
  if (keys.length === 0) return;
  warnedSlots.add(slot.id);
  console.warn(
    `[ExtensionSlot] "${slot.id}": the context value${keys.length > 1 ? "s" : ""} ${keys
      .map((key) => `"${key}"`)
      .join(", ")} ${keys.length > 1 ? "are" : "is"} rebuilt on every render ` +
      "(a new object or array with the same content). That re-renders every filler of the slot on every parent render. " +
      "Memoize the value (useMemo), or declare a `contextKey` on the slot if it is mounted per row.",
  );
}

/** Test hook: forget which slots already warned. */
export function resetUnstableContextWarnings(): void {
  warnedSlots.clear();
}
