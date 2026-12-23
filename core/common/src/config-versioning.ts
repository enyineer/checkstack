import { isBrandedInstance } from "./shared-state";
import { pluginError } from "./plugin-errors";
import { z } from "zod";
import { extractErrorMessage } from "./error-utils";
import type { MigrationChain, MigrationStep } from "./migration";
import { parseConfigUpdate, parseStoredConfig } from "./stored-config";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Storage Interfaces (simple data shapes for DB/API)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Base interface for versioned data stored in database.
 * Simple JSON-serializable shape.
 */
export interface VersionedRecord<T = unknown> {
  /** Schema version of this record */
  version: number;
  /** The actual data payload */
  data: T;
  /** When the last migration was applied (if any) */
  migratedAt?: Date;
  /** Original version before any migrations were applied */
  originalVersion?: number;
}

/**
 * Versioned record with plugin context.
 * Used for plugin-wide configuration storage.
 */
export interface VersionedPluginRecord<T = unknown> extends VersionedRecord<T> {
  /** Plugin ID that owns this configuration */
  pluginId: string;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Migration Types
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * The canonical `Migration` definition lives in `@checkstack/common` so
 * that low-level packages (`@checkstack/cache-api`, `@checkstack/queue-api`)
 * can reference it without depending on `backend-api` and creating a
 * publish-time dependency cycle. Backend code imports it from here.
 */

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Migration Chain Validation
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Options for {@link assertMigrationChainFromV1}.
 */
export interface AssertMigrationChainOptions {
  /** Target/current schema version the chain must reach. */
  version: number;
  /** The ordered (or unordered) set of migration steps covering the chain. */
  migrations: readonly Pick<MigrationStep, "fromVersion" | "toVersion">[];
}

/**
 * Standalone, pure structural guard that a migration chain is COMPLETE and
 * contiguous from version 1 up to the given `version`: every applicable step
 * increments by exactly 1, there are no gaps, and the chain reaches
 * `version`. No `migrate()` is ever invoked — this only inspects the
 * `fromVersion` / `toVersion` discriminators.
 *
 * A `version: 1` config with no migrations passes trivially. Any
 * `version > 1` requires a covering chain; an incomplete chain is a latent
 * read failure (the read path would only discover it when it first tries to
 * migrate a genuinely-old stored blob), so callers use this to fail fast at
 * boot / registration instead.
 *
 * This is the single shared implementation behind both {@link Versioned}'s
 * construction guard and its non-throwing {@link Versioned.validateMigrationChainFromV1}
 * variant, and is reused by the auth strategy registration guard.
 *
 * @throws Error with a descriptive message on the first problem found.
 */
export function assertMigrationChainFromV1({
  version,
  migrations,
}: AssertMigrationChainOptions): void {
  const sorted = migrations.toSorted((a, b) => a.fromVersion - b.fromVersion);

  let expectedVersion = 1;
  for (const migration of sorted) {
    if (migration.fromVersion < 1) continue;
    if (migration.toVersion > version) break;

    if (migration.fromVersion !== expectedVersion) {
      throw pluginError({ code: "CSP306", message: `Migration chain broken: expected migration from version ${expectedVersion}, ` +
          `but found migration from version ${migration.fromVersion}` });
    }
    if (migration.toVersion !== migration.fromVersion + 1) {
      throw pluginError({ code: "CSP306", message: `Migration must increment version by 1: migration from ${migration.fromVersion} ` +
          `to ${migration.toVersion} is invalid` });
    }
    expectedVersion = migration.toVersion;
  }

  if (expectedVersion !== version) {
    throw pluginError({ code: "CSP306", message: `Migration chain incomplete: reaches version ${expectedVersion}, ` +
        `but target version is ${version}` });
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Parse Result Types
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export type ParseSuccess<T> = { ok: true; data: T };
export type ParseError = { ok: false; error: Error };
export type ParseResult<T> = ParseSuccess<T> | ParseError;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Versioned<T> Class
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Options for creating a Versioned instance.
 *
 * `TIn` is the schema's INPUT shape (what `schema.parse` accepts: a field with
 * a `.default()` may be missing). The migration chain must END in it, so a
 * chain whose last step produces the wrong shape does not compile. It is
 * inferred from `schema`, never from `migrations`.
 */
export interface VersionedOptions<T, TIn = unknown> {
  /** Current schema version */
  version: number;
  /** Zod schema for validation */
  schema: z.ZodType<T, TIn>;
  /**
   * The typed migration chain from version 1 up to `version`, built with
   * `migrationChain<V1>().step(...)`. Its last step must produce `TIn`.
   */
  migrations?: MigrationChain<NoInfer<TIn>>;
}

const VERSIONED_BRAND = Symbol.for("checkstack.common.Versioned");

/**
 * Unified versioned schema handler.
 * Combines type definition, validation, and migration in one API.
 *
 * @example
 * ```typescript
 * const configType = new Versioned({
 *   version: 2,
 *   schema: z.object({ url: z.string(), method: z.enum(["GET", "POST"]) }),
 *   migrations: migrationChain<{ url: string }>().step({
 *     fromVersion: 1,
 *     toVersion: 2,
 *     description: "Add method",
 *     migrate: (v1) => ({ ...v1, method: "GET" as const }),
 *   }),
 * });
 *
 * // Create new versioned data
 * const record = configType.create({ url: "https://example.com", method: "GET" });
 *
 * // Parse stored data (auto-migrates and validates)
 * const config = await configType.parse(record);
 * ```
 */
export class Versioned<T, TIn = unknown> {
  /** Recognized by `instanceof` across copies of this package. */
  readonly [VERSIONED_BRAND] = true as const;

  static [Symbol.hasInstance](value: unknown): boolean {
    return isBrandedInstance({
      self: this,
      base: Versioned,
      brand: VERSIONED_BRAND,
      value,
    });
  }

  readonly version: number;
  readonly schema: z.ZodType<T>;
  private readonly _migrations: readonly MigrationStep[];
  private readonly _migrationExamples: readonly unknown[];

  constructor(options: VersionedOptions<T, TIn>) {
    this.version = options.version;
    this.schema = options.schema;
    this._migrations = options.migrations?.steps ?? [];
    this._migrationExamples = options.migrations?.examples ?? [];

    // Fail fast at construction (i.e. at module import / plugin
    // registration) if this Versioned's v1->version migration chain is
    // incomplete or broken. A `version: 1` config with no migrations
    // passes trivially. Any `version > 1` without a covering chain would
    // otherwise fail lazily on the first stale `parseAssumingV1` read — we
    // surface it at boot instead. This single guard covers every Versioned
    // instance repo-wide.
    assertMigrationChainFromV1({
      version: this.version,
      migrations: this._migrations,
    });
  }

  /**
   * The migration steps of this versioned schema, type-erased (they were
   * type-checked when the chain was built). For structural checks; to run
   * them use {@link migrateRecord} or a parse method.
   */
  get migrations(): readonly MigrationStep[] {
    return this._migrations;
  }

  /**
   * The version-1 examples declared on the migration chain
   * (`migrationChain<V1>({ examples })`). Each must migrate to a value the
   * current schema accepts; `scripts/versioned-migration-examples.test.ts`
   * checks every registered definition's examples.
   */
  get migrationExamples(): readonly unknown[] {
    return this._migrationExamples;
  }

  /**
   * Run the migration chain on a stored record WITHOUT validating the result
   * against the schema: for a caller that applies its own processing (the
   * config store decrypts secret fields first) and validates afterwards.
   */
  async migrateRecord(
    input: VersionedRecord<unknown>,
  ): Promise<VersionedRecord<unknown>> {
    return this.migrateToVersion(input);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Data Parsing (load from storage)
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Parse and migrate stored data to current version.
   * Returns just the data payload.
   * @throws ZodError on validation failure
   * @throws Error on migration failure
   */
  async parse(input: VersionedRecord<unknown>): Promise<T> {
    const migrated = await this.migrateToVersion(input);
    return this.schema.parse(migrated.data);
  }

  /**
   * Safe parse - returns result object instead of throwing.
   */
  async safeParse(input: VersionedRecord<unknown>): Promise<ParseResult<T>> {
    try {
      const data = await this.parse(input);
      return { ok: true, data };
    } catch (error) {
      return { ok: false, error: error as Error };
    }
  }

  /**
   * Parse and return full VersionedRecord wrapper (preserves metadata).
   */
  async parseRecord(
    input: VersionedRecord<unknown>
  ): Promise<VersionedRecord<T>> {
    const migrated = await this.migrateToVersion(input);
    const validated = this.schema.parse(migrated.data);
    return { ...migrated, data: validated };
  }

  /**
   * Parse raw data that was stored UNVERSIONED, assuming it was written
   * at version 1.
   *
   * Many config blobs predate explicit versioning and live nested in a
   * larger JSON document (e.g. an automation `definition`) without a
   * `version` discriminator. Reading them is "assume v1 on read": wrap the
   * raw value as `{ version: 1, data }`, run the migration chain up to the
   * current version, then validate.
   *
   * For a v1-with-no-migrations config this is just a validate; for a
   * config whose `version > 1` it runs the full migration chain first, so
   * removed/renamed fields are migrated away before validation.
   *
   * Validation is LENIENT (unknown keys are stripped, not rejected) — use
   * this on the runtime/read path so a stored config that picked up an
   * extra key survives schema evolution.
   *
   * @throws ZodError on validation failure
   * @throws Error on migration failure
   */
  async parseAssumingV1(rawData: unknown): Promise<T> {
    return this.parse({ version: 1, data: rawData });
  }

  /**
   * Like {@link parseAssumingV1}, but TOLERANT of bound violations (see
   * {@link parseStoredConfig}): a stored config that only exceeds a limit
   * tightened since it was saved is returned as stored and reported through
   * `onBoundViolation`; any other validation issue still throws. Use on read
   * paths that load previously stored configs.
   *
   * @throws ZodError on a non-bound validation failure
   * @throws Error on migration failure
   */
  async parseStoredAssumingV1({
    rawData,
    onBoundViolation,
  }: {
    rawData: unknown;
    onBoundViolation?: (args: { paths: string[] }) => void;
  }): Promise<T> {
    const migrated = await this.migrateToVersion({ version: 1, data: rawData });
    return parseStoredConfig({
      schema: this.schema,
      data: migrated.data,
      onBoundViolation,
    });
  }

  /**
   * Like {@link parseAssumingV1}, but the FINAL validation is STRICT:
   * unknown keys on a plain-object schema are rejected rather than
   * stripped.
   *
   * Migrate-then-STRICT is the editor/validation path: removed or renamed
   * fields are migrated away by the chain (so stored configs survive
   * schema evolution), while genuine typos — keys no migration accounts
   * for — still surface to the operator.
   *
   * Strict handling mirrors the object-vs-non-object split used by the
   * automation definition validator: only `z.ZodObject` schemas can be
   * tightened with `.strict()`; unions, records, and primitives fall back
   * to a normal parse.
   *
   * @throws ZodError on validation failure
   * @throws Error on migration failure
   */
  async parseStrictAssumingV1(rawData: unknown): Promise<T> {
    const migrated = await this.migrateToVersion({ version: 1, data: rawData });
    return this.strictValidate(migrated.data);
  }

  /**
   * Validate an EDIT of a config that was stored UNVERSIONED. Migrates both the
   * edited and the stored value, then validates strictly like
   * {@link parseStrictAssumingV1}, but a field that still holds its stored
   * value may exceed a limit tightened since it was saved
   * ({@link parseConfigUpdate}). `storedData: undefined` is a new config.
   *
   * @throws ZodError with the problems the edit introduced
   * @throws Error on migration failure
   */
  async parseStrictUpdateAssumingV1({
    rawData,
    storedData,
  }: {
    rawData: unknown;
    storedData: unknown;
  }): Promise<T> {
    const migrated = await this.migrateToVersion({ version: 1, data: rawData });
    let stored: unknown;
    if (storedData !== undefined && storedData !== null) {
      try {
        const migratedStored = await this.migrateToVersion({ version: 1, data: storedData });
        stored = migratedStored.data;
      } catch {
        // A stored value that no longer migrates grandfathers nothing.
        stored = undefined;
      }
    }
    return parseConfigUpdate({ schema: this.strictSchema(), data: migrated.data, stored });
  }

  /** Validate an EDIT of an already-current config; see {@link parseConfigUpdate}. */
  validateUpdate({ data, stored }: { data: unknown; stored: unknown }): T {
    return parseConfigUpdate({ schema: this.schema, data, stored });
  }

  /** Validate an already-current STORED config; see {@link parseStoredConfig}. */
  validateStored({ data }: { data: unknown }): T {
    return parseStoredConfig({ schema: this.schema, data });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Data Creation (wrap new data)
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Create a new VersionedRecord wrapper for fresh data.
   * Validates data against schema.
   */
  create(data: T): VersionedRecord<T> {
    return {
      version: this.version,
      data: this.schema.parse(data),
    };
  }

  /**
   * Create with plugin context for plugin-wide configs.
   */
  createForPlugin({
    data,
    pluginId,
  }: {
    data: T;
    pluginId: string;
  }): VersionedPluginRecord<T> {
    return {
      version: this.version,
      data: this.schema.parse(data),
      pluginId,
    };
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Utilities
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Check if data needs migration to reach current version.
   */
  needsMigration(input: VersionedRecord<unknown>): boolean {
    return input.version !== this.version;
  }

  /**
   * Structural check (no `migrate()` invocation) that this config has a
   * COMPLETE, contiguous migration chain from version 1 to its current
   * `version`: every step increments by exactly 1 and the chain reaches
   * `version` with no gaps or detours.
   *
   * For a `version: 1` config this is trivially satisfied (no migrations
   * needed). For any `version > 1` it requires a covering chain — which is
   * exactly what {@link parseAssumingV1} relies on, so a missing chain is a
   * latent read failure. Returns the first problem found, or `undefined`
   * when the chain is complete.
   *
   * Intended for a CI contract test that enumerates every registered config
   * and fails the build if a future `version` bump ships without a covering
   * migration — zero per-config upkeep.
   */
  validateMigrationChainFromV1(): string | undefined {
    try {
      assertMigrationChainFromV1({
        version: this.version,
        migrations: this._migrations,
      });
      return undefined;
    } catch (error) {
      return extractErrorMessage(error);
    }
  }

  /**
   * Validate data without migration (schema.parse wrapper).
   * For data already at current version.
   */
  validate(data: unknown): T {
    return this.schema.parse(data);
  }

  /**
   * Safe validate - returns result object instead of throwing.
   */
  safeValidate(data: unknown): ReturnType<z.ZodType<T>["safeParse"]> {
    return this.schema.safeParse(data);
  }

  /**
   * Validate in STRICT mode: when the schema is a plain object, unknown
   * keys are rejected; otherwise (unions/records/primitives) fall back to
   * a normal parse. Used by {@link parseStrictAssumingV1}.
   */
  private strictValidate(data: unknown): T {
    return this.strictSchema().parse(data);
  }

  private strictSchema(): z.ZodType<T> {
    // `.strict()` only narrows accepted keys; the parsed output shape is
    // identical to the base object schema's, but its inferred type loses
    // the `T` brand. The cast restores it without changing runtime
    // behaviour.
    return this.schema instanceof z.ZodObject
      ? (this.schema.strict() as unknown as z.ZodType<T>)
      : this.schema;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Internal migration logic
  // ─────────────────────────────────────────────────────────────────────────

  private async migrateToVersion(
    input: VersionedRecord<unknown>
  ): Promise<VersionedRecord<unknown>> {
    if (input.version === this.version) {
      return input;
    }

    // Validate migration chain
    this.validateMigrationChain(input.version);

    // Sort and filter applicable migrations
    const applicable = this.migrations
      .filter(
        (m) => m.fromVersion >= input.version && m.toVersion <= this.version
      )
      .toSorted((a, b) => a.fromVersion - b.fromVersion);

    // Run migrations sequentially
    let currentData = input.data;
    let currentVersion = input.version;
    const originalVersion = input.originalVersion ?? input.version;

    for (const migration of applicable) {
      try {
        currentData = await migration.migrate(currentData);
        currentVersion = migration.toVersion;
      } catch (error) {
        throw new Error(
          `Migration from v${migration.fromVersion} to v${migration.toVersion} failed: ${error}`
        );
      }
    }

    return {
      version: currentVersion,
      data: currentData,
      migratedAt: new Date(),
      originalVersion,
    };
  }

  private validateMigrationChain(fromVersion: number): void {
    const sorted = this.migrations.toSorted(
      (a, b) => a.fromVersion - b.fromVersion
    );

    let expectedVersion = fromVersion;
    for (const migration of sorted) {
      if (migration.fromVersion < fromVersion) continue;
      if (migration.toVersion > this.version) break;

      if (migration.fromVersion !== expectedVersion) {
        throw pluginError({ code: "CSP306", message: `Migration chain broken: expected migration from version ${expectedVersion}, ` +
            `but found migration from version ${migration.fromVersion}` });
      }
      if (migration.toVersion !== migration.fromVersion + 1) {
        throw pluginError({ code: "CSP306", message: `Migration must increment version by 1: migration from ${migration.fromVersion} ` +
            `to ${migration.toVersion} is invalid` });
      }
      expectedVersion = migration.toVersion;
    }

    if (expectedVersion !== this.version) {
      throw pluginError({ code: "CSP306", message: `Migration chain incomplete: reaches version ${expectedVersion}, ` +
          `but target version is ${this.version}` });
    }
  }
}
