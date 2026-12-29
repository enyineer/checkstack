import { missingAllowedHostsMessage } from "./allowed-hosts-guard";
import { carryLegacyRules, collectAssertionSetIssues } from "./assertion-sets";
/**
 * Deep validation of a proposed health-check configuration.
 *
 * `CreateHealthCheckConfigurationSchema` only validates the structural shape -
 * `config` and each collector `config` are typed as `z.record(z.unknown())`,
 * so it never checks a value against the strategy's / collector's own schema.
 * This module fills the gap with the SAME migrate-then-validate-strict logic
 * the GitOps apply path uses (`parseStrictAssumingV1`), so propose-time errors
 * match apply-time errors:
 *
 *   - unknown strategy / collector ids,
 *   - strategy `config` that violates the strategy's versioned config schema
 *     (wrong type, missing required field, AND - because validation is strict -
 *     unknown/typo'd keys),
 *   - each collector `config` that violates the collector's config schema.
 *
 * Returned issue `path`s are dot-joinable for display, e.g. `config.url` or
 * `collectors.0.config.path`. This is the shared validator behind the
 * `validateConfiguration` RPC; the GitOps reconcile path uses the same
 * migrate-then-strict helper ({@link validateVersionedConfigStrict}) so the two
 * code paths agree on what counts as valid.
 */
import { z } from "zod";
import type { Versioned } from "@checkstack/common";
import type {
  HealthCheckRegistry,
  CollectorRegistry,
} from "@checkstack/healthcheck-backend-api";
import { extractErrorMessage } from "@checkstack/common";
import type { ValidateConfigurationInput } from "@checkstack/healthcheck-common";
import type { EntryWithAssertions } from "./ai/assertion-validation";

export interface ConfigurationIssue {
  path: Array<string | number>;
  message: string;
}

/**
 * Migrate (assuming the stored value was written at v1) then STRICT-parse a
 * `Versioned` config. Returns the validated value on success, or the list of
 * issues on failure. Migration errors (a broken chain or a throwing `migrate`)
 * are reported as a single issue at `basePath` rather than thrown, so one bad
 * config can't abort the whole validation. Shared by the `validateConfiguration`
 * RPC and the GitOps reconcile path.
 */
export async function validateVersionedConfigStrict({
  config,
  value,
  stored,
  basePath,
}: {
  config: Versioned<unknown>;
  value: unknown;
  /**
   * The config stored for this entry now, when it is an edit. A field that
   * still holds its stored value may exceed a limit tightened since it was
   * saved (`parseConfigUpdate`), so an old check stays editable.
   */
  stored?: unknown;
  basePath: Array<string | number>;
}): Promise<
  { ok: true; value: unknown } | { ok: false; issues: ConfigurationIssue[] }
> {
  try {
    const validated = await config.parseStrictUpdateAssumingV1({ rawData: value, storedData: stored });
    return { ok: true, value: validated };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return {
        ok: false,
        issues: error.issues.map((issue) => ({
          path: [
            ...basePath,
            ...issue.path.map((segment) => toPathSegment(segment)),
          ],
          message: issue.message,
        })),
      };
    }
    return {
      ok: false,
      issues: [{ path: basePath, message: extractErrorMessage(error) }],
    };
  }
}

/**
 * Deep-validate a proposed configuration against the live registries WITHOUT
 * persisting anything. Returns an empty array when the configuration is fully
 * valid. Strategy/collector lookup is by fully-qualified id, matching the
 * GitOps reconcile path and the create path's stored `strategyId`.
 */
export interface StoredConfigurationConfigs {
  strategyId: string;
  config: Record<string, unknown>;
  collectors?: ReadonlyArray<{
    id?: string;
    collectorId: string;
    config: Record<string, unknown>;
    assertions?: EntryWithAssertions["assertions"];
  }> | null;
}

/** The stored config of the collector entry an edited one replaces: same id, else same collector. */
export function storedCollectorConfig({
  stored,
  entry,
}: {
  stored: StoredConfigurationConfigs | undefined;
  entry: { id?: string; collectorId: string };
}): Record<string, unknown> | undefined {
  const candidates = (stored?.collectors ?? []).filter(
    (candidate) => candidate.collectorId === entry.collectorId,
  );
  return (candidates.find((candidate) => candidate.id === entry.id) ?? candidates[0])?.config;
}

export async function collectConfigurationIssues({
  input,
  stored,
  registry,
  collectorRegistry,
}: {
  /** The stored configuration, when validating an edit of it. */
  stored?: StoredConfigurationConfigs;
  /** `existingConfigurationId` is set when validating an edit of a stored check. */
  input: ValidateConfigurationInput & { existingConfigurationId?: string };
  registry: HealthCheckRegistry;
  collectorRegistry: CollectorRegistry;
}): Promise<ConfigurationIssue[]> {
  const issues: ConfigurationIssue[] = [];

  // ── Strategy resolution ──────────────────────────────────────────────────
  const allStrategies = registry.getStrategiesWithMeta();
  const matchedStrategy = allStrategies.find(
    (s) => s.qualifiedId === input.strategyId,
  );
  if (!matchedStrategy) {
    const known = allStrategies.map((s) => s.qualifiedId).join(", ");
    issues.push({
      path: ["strategyId"],
      message: `Unknown check type "${input.strategyId}". Available: ${known || "(none)"}.`,
    });
    // No strategy means the config can't be schema-validated; surface the
    // strategy issue alone so the operator fixes that first.
    return issues;
  }

  // ── Strategy config (migrate-then-validate-strict) ───────────────────────
  const strategyResult = await validateVersionedConfigStrict({
    config: matchedStrategy.strategy.config,
    value: input.config,
    stored: stored?.config,
    basePath: ["config"],
  });
  if (!strategyResult.ok) {
    issues.push(...strategyResult.issues);
  }

  const missingAllowedHosts = missingAllowedHostsMessage({
    next: input,
    stored,
    registry,
    collectorRegistry,
  });
  if (missingAllowedHosts) {
    issues.push({ path: ["config", "allowedHosts"], message: missingAllowedHosts });
  }

  // ── Collector resolution + config (migrate-then-validate-strict) ─────────
  const allCollectors = collectorRegistry.getCollectors();
  for (const [index, entry] of (input.collectors ?? []).entries()) {
    const matchedCollector = allCollectors.find(
      (c) => c.qualifiedId === entry.collectorId,
    );
    if (!matchedCollector) {
      const known = allCollectors.map((c) => c.qualifiedId).join(", ");
      issues.push({
        path: ["collectors", index, "collectorId"],
        message: `Unknown check item "${entry.collectorId}". Available: ${known || "(none)"}.`,
      });
      continue;
    }

    const collectorResult = await validateVersionedConfigStrict({
      config: matchedCollector.collector.config,
      value: entry.config,
      stored: storedCollectorConfig({ stored, entry }),
      basePath: ["collectors", index, "config"],
    });
    if (!collectorResult.ok) {
      issues.push(...collectorResult.issues);
      continue;
    }

    // ── Collector semantic validation (needs live data) ────────────────────
    const semanticIssues = await collectSemanticIssues({
      validateConfig: matchedCollector.collector.validateConfig?.bind(
        matchedCollector.collector,
      ),
      config: collectorResult.value,
      strategyConfig: input.config,
    });
    issues.push(
      ...semanticIssues.map((issue) => ({
        path: ["collectors", index, "config", ...issue.path],
        message: issue.message,
      })),
    );

    // ── Duplicate guard (also enforced on create) ──────────────────────────
    const duplicate = await collectDuplicateIssue({
      checkDuplicate: matchedCollector.collector.checkDuplicate?.bind(
        matchedCollector.collector,
      ),
      config: collectorResult.value,
      strategyConfig: input.config,
      existingConfigurationId: input.existingConfigurationId,
    });
    if (duplicate) {
      issues.push({
        path: ["collectors", index, "config", ...duplicate.path],
        message: duplicate.message,
      });
    }
  }

  // ── Rules (assertion model v2) against each result contract ─────────────
  issues.push(
    ...collectAssertionSetIssues({
      collectors: carryLegacyRules({
        collectors: input.collectors,
        stored: stored?.collectors,
      }),
      stored: stored?.collectors,
      collectorRegistry,
    }),
  );

  return issues;
}

/**
 * Run a collector's optional `checkDuplicate`. A throw (the lookup failed) is
 * not a verdict, so it reports no duplicate rather than blocking a save.
 */
export async function collectDuplicateIssue({
  checkDuplicate,
  config,
  strategyConfig,
  existingConfigurationId,
}: {
  checkDuplicate:
    | ((params: {
        config: unknown;
        strategyConfig: Record<string, unknown>;
        existingConfigurationId?: string;
      }) => Promise<ConfigurationIssue | undefined>)
    | undefined;
  config: unknown;
  strategyConfig: Record<string, unknown>;
  existingConfigurationId?: string;
}): Promise<ConfigurationIssue | undefined> {
  if (!checkDuplicate) return undefined;
  try {
    return await checkDuplicate({ config, strategyConfig, existingConfigurationId });
  } catch {
    return undefined;
  }
}

/**
 * Server-side duplicate guard of the create paths: the first duplicate any
 * collector of the proposed configuration reports, or `undefined`. Collector
 * ids that are unknown or whose config does not parse are skipped here (the
 * create path has its own validation); only a clear duplicate is returned.
 */
export async function findCollectorDuplicate({
  strategyConfig,
  collectors,
  collectorRegistry,
  existingConfigurationId,
}: {
  existingConfigurationId?: string;
  strategyConfig: Record<string, unknown>;
  collectors: ReadonlyArray<{
    id?: string;
    collectorId: string;
    config: Record<string, unknown>;
  }>;
  collectorRegistry: CollectorRegistry;
}): Promise<ConfigurationIssue | undefined> {
  for (const [index, entry] of collectors.entries()) {
    const matched = collectorRegistry.getCollector(entry.collectorId);
    if (!matched?.collector.checkDuplicate) continue;
    const parsed = await validateVersionedConfigStrict({
      config: matched.collector.config,
      value: entry.config,
      basePath: ["collectors", index, "config"],
    });
    if (!parsed.ok) continue;
    const duplicate = await collectDuplicateIssue({
      checkDuplicate: matched.collector.checkDuplicate.bind(matched.collector),
      config: parsed.value,
      strategyConfig,
      existingConfigurationId,
    });
    if (duplicate) {
      return {
        path: ["collectors", index, "config", ...duplicate.path],
        message: duplicate.message,
      };
    }
  }
  return undefined;
}

/**
 * The duplicate keys (`CollectorStrategy.duplicateKey`) of the collectors of a
 * proposed configuration: what the create/update paths lock on. Unknown
 * collectors and configs that do not parse yield no key.
 */
export async function collectDuplicateKeys({
  strategyConfig,
  collectors,
  collectorRegistry,
}: {
  strategyConfig: Record<string, unknown>;
  collectors: ReadonlyArray<{
    collectorId: string;
    config: Record<string, unknown>;
  }>;
  collectorRegistry: CollectorRegistry;
}): Promise<string[]> {
  const keys: string[] = [];
  for (const [index, entry] of collectors.entries()) {
    const matched = collectorRegistry.getCollector(entry.collectorId);
    if (!matched?.collector.duplicateKey) continue;
    const parsed = await validateVersionedConfigStrict({
      config: matched.collector.config,
      value: entry.config,
      basePath: ["collectors", index, "config"],
    });
    if (!parsed.ok) continue;
    const key = matched.collector.duplicateKey({
      config: parsed.value,
      strategyConfig,
    });
    if (key) keys.push(`${entry.collectorId}:${key}`);
  }
  return keys;
}

/**
 * Run a collector's optional semantic `validateConfig`. A throw (the lookup
 * failed, e.g. the database is unreachable) is not a verdict on the config, so
 * it yields no issues rather than rejecting a draft that may well be valid.
 */
export async function collectSemanticIssues({
  validateConfig,
  config,
  strategyConfig,
}: {
  validateConfig:
    | ((params: {
        config: unknown;
        strategyConfig: Record<string, unknown>;
      }) => Promise<ConfigurationIssue[]>)
    | undefined;
  config: unknown;
  strategyConfig: Record<string, unknown>;
}): Promise<ConfigurationIssue[]> {
  if (!validateConfig) return [];
  try {
    return await validateConfig({ config, strategyConfig });
  } catch {
    return [];
  }
}

/**
 * Zod issue paths are `PropertyKey[]` (string | number | symbol). The contract
 * issue path is `(string | number)[]`, so coerce the rare symbol segment to its
 * string form.
 */
function toPathSegment(segment: PropertyKey): string | number {
  return typeof segment === "number" || typeof segment === "string"
    ? segment
    : String(segment);
}
