import { pluginError } from "./plugin-errors";

/**
 * State the platform and a plugin must see as ONE thing, whatever copy of the
 * module reads it.
 *
 * A module-level `new Map()` is private to the copy of the package that ran it.
 * A plugin can bring its own copy of a contract package (bundled into its
 * frontend remote, or shipped inside its tarball), and that copy would then
 * register into a registry the platform never looks at. That is how a
 * `secret()` field once lost its secret marker. State declared here lives on
 * `globalThis` under a stable key, so every copy gets the same object.
 *
 * `version` describes the SHAPE of the value. It is a compatibility promise:
 * within one major release of Checkstack it never changes for a key, so an
 * older and a newer copy always agree. When two copies disagree anyway, the
 * later one throws instead of silently working on separate state.
 *
 * Use it for registries and for anything one side writes and the other reads.
 * A cache that every copy may keep for itself stays a plain module variable
 * with a `@perCopy` note (`scripts/shared-module-state.test.ts`).
 */
const HOLDER_KEY = Symbol.for("checkstack.sharedState");

interface SharedEntry {
  readonly version: number;
  readonly value: unknown;
}

function holder(): Map<string, SharedEntry> {
  const target = globalThis as unknown as Record<
    symbol,
    Map<string, SharedEntry> | undefined
  >;
  target[HOLDER_KEY] ??= new Map<string, SharedEntry>();
  return target[HOLDER_KEY];
}

/** The one process-wide value of `key`, created by the first copy that asks. */
export function sharedState<T>({
  key,
  version = 1,
  create,
}: {
  /** `<package>.<name>`, e.g. `common.configRegistry`. */
  key: string;
  /** Shape version of the value (see above). */
  version?: number;
  create: () => T;
}): T {
  const entries = holder();
  const existing = entries.get(key);
  if (existing) {
    if (existing.version !== version) {
      throw pluginError({
        code: "CSP103",
        message:
          `The shared state '${key}' exists in version ${existing.version}, but this copy of the package expects version ${version}. ` +
          `A plugin brought its own copy of a @checkstack/* package that does not match the platform. ` +
          `Rebuild the plugin against this Checkstack release and do not bundle @checkstack/* packages.`,
      });
    }
    // Safe by construction: one key is always created with the same `T`.
    return existing.value as T;
  }
  const value = create();
  entries.set(key, { version, value });
  return value;
}

/**
 * Makes `value instanceof Base` true for an instance created by ANY copy of the
 * package, by checking a `Symbol.for` brand instead of the constructor.
 *
 * ```ts
 * const BRAND = classBrand("backend-api.TransportStageError");
 * export class TransportStageError extends Error {
 *   readonly [BRAND] = true;
 *   static override [Symbol.hasInstance](value: unknown): boolean {
 *     return isBrandedInstance({ self: this, base: TransportStageError, brand: BRAND, value });
 *   }
 * }
 * ```
 *
 * A subclass keeps the normal check: only the base class is branded.
 */
export function isBrandedInstance({
  self,
  base,
  brand,
  value,
}: {
  /** The class on the right of `instanceof` (`this`). */
  self: unknown;
  /** The class that declares the brand. */
  base: unknown;
  brand: symbol;
  value: unknown;
}): boolean {
  if (typeof value !== "object" || value === null) return false;
  if (self !== base) {
    return Function.prototype[Symbol.hasInstance].call(
      self as (...args: never[]) => unknown,
      value,
    );
  }
  return (value as Record<symbol, unknown>)[brand] === true;
}
