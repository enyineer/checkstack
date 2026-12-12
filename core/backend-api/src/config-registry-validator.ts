import type { ConfigRegistryRef } from "@checkstack/common";
import type { z } from "zod";
import { createExtensionPoint } from "./extension-point";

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
  createExtensionPoint<ConfigRegistryValidatorExtensionPoint>(
    "ai.configRegistryValidator",
  );
