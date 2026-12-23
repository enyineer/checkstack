/**
 * Type-safe migration from one data version to another.
 * Used for backward-compatible schema evolution (see `Versioned` and
 * {@link migrationChain}).
 *
 * Lives in `@checkstack/common` (rather than `@checkstack/backend-api`) so that
 * low-level packages such as `@checkstack/cache-api` and `@checkstack/queue-api`
 * can reference it without taking a dependency on `backend-api` - which would
 * create a publish-time dependency cycle. `@checkstack/backend-api` re-exports
 * it for backward compatibility.
 */
export interface Migration<TFrom = unknown, TTo = unknown> {
  /** Version number migrating from */
  fromVersion: number;
  /** Version number migrating to (must be fromVersion + 1) */
  toVersion: number;
  /** Human-readable description of what this migration does */
  description: string;
  /** Migration function that transforms old data to new format */
  migrate: (data: TFrom) => TTo | Promise<TTo>;
}

/**
 * One step of a {@link MigrationChain} with its data types erased: what the
 * runtime (the `Versioned` read path, the chain guard, the config store) runs.
 * Only {@link MigrationChain.step} produces these, from a typed
 * {@link Migration}, so the erasure never hides a mismatch.
 */
export interface MigrationStep {
  readonly fromVersion: number;
  readonly toVersion: number;
  readonly description: string;
  readonly migrate: (data: unknown) => unknown;
}

/**
 * An ordered, TYPED migration chain whose last step produces `TOut`.
 *
 * Build it with {@link migrationChain}: every `.step(...)` takes the previous
 * step's output as its input and the chain's type follows the last step, so a
 * `Versioned` (or settings, auth strategy, ...) declaring `migrations` can
 * require that the chain ends in the shape its schema accepts. A step whose
 * input disagrees with the previous output, or a chain whose final output is
 * not the target shape, is a compile error.
 *
 * The first step's input is the declared shape of version 1 (stored data is
 * read as that shape); everything after is checked by the compiler, and the
 * result is still validated by the schema at runtime.
 */
export class MigrationChain<TOut> {
  /**
   * Phantom marker carrying the chain's output type (never set at runtime).
   * Makes `MigrationChain<A>` assignable to `MigrationChain<B>` only when `A`
   * is assignable to `B`.
   */
  declare readonly output?: TOut;

  /** The steps, type-erased, in order. */
  readonly steps: readonly MigrationStep[];

  /**
   * Declared version-1 examples (typed as the v1 shape at
   * {@link migrationChain}). A repo test runs each one through the whole
   * chain and the target schema, so a step that breaks real old data fails
   * CI instead of a user's first read after the upgrade.
   */
  readonly examples: readonly unknown[];

  private constructor(
    steps: readonly MigrationStep[],
    examples: readonly unknown[],
  ) {
    this.steps = steps;
    this.examples = examples;
  }

  /** @internal Use {@link migrationChain}. */
  static start<TFrom>({
    examples = [],
  }: { examples?: readonly TFrom[] } = {}): MigrationChain<TFrom> {
    return new MigrationChain<TFrom>([], examples);
  }

  /**
   * Append the next migration. Its `migrate` receives this chain's output
   * type; the new chain's output is whatever it returns.
   */
  step<TNext>(migration: Migration<TOut, TNext>): MigrationChain<TNext> {
    const erased: MigrationStep = {
      fromVersion: migration.fromVersion,
      toVersion: migration.toVersion,
      description: migration.description,
      // The one place a step's types are dropped: `data` is this chain's
      // `TOut` (the previous step's typed output, or the declared v1 shape).
      migrate: (data) => migration.migrate(data as TOut),
    };
    return new MigrationChain<TNext>([...this.steps, erased], this.examples);
  }
}

/**
 * Start a typed migration chain from the declared version-1 shape `TV1`.
 *
 * Pass `examples`: real version-1 values (typed as `TV1`). The repo test
 * `scripts/versioned-migration-examples.test.ts` migrates each registered
 * definition's examples to the current version and validates them.
 *
 * @example
 * ```ts
 * const config = new Versioned({
 *   version: 3,
 *   schema: z.object({
 *     url: z.string(),
 *     method: z.enum(["GET", "POST"]),
 *     headers: z.record(z.string(), z.string()),
 *   }),
 *   migrations: migrationChain<{ url: string }>()
 *     .step({ fromVersion: 1, toVersion: 2, description: "Add method",
 *       migrate: (v1) => ({ ...v1, method: "GET" as const }) })
 *     .step({ fromVersion: 2, toVersion: 3, description: "Add headers",
 *       migrate: (v2) => ({ ...v2, headers: {} }) }),
 * });
 * ```
 */
export function migrationChain<TV1>(
  options: { examples?: readonly TV1[] } = {},
): MigrationChain<TV1> {
  return MigrationChain.start<TV1>(options);
}
