/**
 * A value that exists only once a plugin's `init` has run, readable from
 * callbacks registered earlier, in `register()`.
 *
 * `register()` is the phase to contribute to extension points (a GitOps kind,
 * an automation action), but what those contributions use (a service over the
 * database, a client) is built in `init`. Declare the holder in `register()`,
 * hand `holder.get` to the contribution as its lazy accessor and call
 * `holder.provide(value)` in `init`. Reading it earlier is a programming error
 * and throws, naming what was missing.
 *
 * Holds a reference to something this pod built, never shared state: every pod
 * builds its own, from the same database.
 */
export interface LateBound<T> {
  /** The provided value; throws when `init` has not provided it yet. */
  get: () => T;
  /** Supply the value. Call once, from `init`. */
  provide: (value: T) => void;
}

export function createLateBound<T>({ what }: { what: string }): LateBound<T> {
  let holder: { value: T } | undefined;
  return {
    get: () => {
      if (!holder) {
        throw new Error(
          `${what} is not available yet: it is provided in init and was read before then.`,
        );
      }
      return holder.value;
    },
    provide: (value) => {
      holder = { value };
    },
  };
}
