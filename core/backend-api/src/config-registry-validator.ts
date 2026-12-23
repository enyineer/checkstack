import type { ConfigRegistryRef } from "@checkstack/common";
import type { z } from "zod";
import { createExtensionPoint } from "./extension-point";
import type { Versioned } from "./config-versioning";

/**
 * How the AI dry run validates the opaque config of one plugin registry
 * (integration providers, notification strategies, auth strategies, telemetry
 * source types).
 *
 * A contract marks the opaque field with `registryConfig({ registry, ... })`
 * (`@checkstack/common`); the platform plugin that OWNS the registry supplies
 * this validator, so the generated dry run of every procedure carrying the
 * marker checks the inner config against the real part schema and reports
 * every issue with its path and a fix. The AI backend consumes the
 * contributions; the contributor depends only on `backend-api`.
 */
export interface ConfigRegistryValidator {
  /** The registry the validator covers (from the owner's `*-common`). */
  registry: ConfigRegistryRef;
  /** Config schema of one registered part, undefined when no part has the id. */
  schemaOf(args: { typeId: string }): z.ZodType | undefined;
  /**
   * The versioned config (current schema, version and migration chain) of one
   * registered part. When given, the dry run ALSO accepts a config written in
   * an OLDER shape of the part: an input that fails the current schema is
   * migrated from version 1 and re-checked, so an agent that re-sends a config
   * it read before a schema bump is not told its (still migratable) config is
   * invalid. `schemaOf` keeps driving the field list and the fix hints, so it
   * must be the same object's `schema`. Implement it whenever the part's
   * config is a `Versioned` (every registry except auth strategies today).
   */
  configOf?(args: { typeId: string }): Versioned<unknown> | undefined;
  /** Every registered part id, named in the fix of an unknown-id issue. */
  typeIds(): string[];
  /**
   * The part id of an existing object, for a marker with `objectIdField` (an
   * update that does not repeat the type). Undefined when the object is gone.
   */
  typeOfObject?(args: { objectId: string }): Promise<string | undefined>;
}

export interface ConfigRegistryValidatorExtensionPoint {
  register(validator: ConfigRegistryValidator): void;
}

/**
 * Contribute the validator of a config registry your plugin owns. Every
 * `registryConfig` marker in a contract needs exactly one validator
 * (`scripts/registry-config-validators.test.ts` enforces it).
 */
export const configRegistryValidatorExtensionPoint =
  createExtensionPoint<ConfigRegistryValidatorExtensionPoint>({
    plugin: { pluginId: "ai" },
    id: "configRegistryValidator",
    contributions: { register: { ids: "qualified", idAt: "registry.id" } },
    description: "Contribute the validator of a config registry your plugin owns.",
    since: "1.0.0",
  });

/**
 * The registered part's config as a {@link Versioned} when it is one (a part
 * stored as a bare schema yields `undefined`), for a validator's `configOf`.
 */
export function versionedConfigOf({
  config,
}: {
  config: unknown;
}): Versioned<unknown> | undefined {
  if (
    typeof config === "object" &&
    config !== null &&
    typeof (config as { migrateRecord?: unknown }).migrateRecord === "function"
  ) {
    return config as Versioned<unknown>;
  }
  return undefined;
}
