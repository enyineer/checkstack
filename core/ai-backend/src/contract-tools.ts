import type { Logger } from "@checkstack/common";
import { extractErrorMessage, type ToolName } from "@checkstack/common";
import type { AiToolRegistry } from "./tool-registry";
import {
  buildProjectedTool,
  collectNamedResourceTypes,
  collectContractExposures,
  projectedToolName,
  type ProjectedToolSpec,
} from "./projection";
import { toProviderToolName } from "./tool-name";
import type { RegistryConfigValidators } from "./registry-config-validation";

/** Everything wrong that a sync found. Each entry is also logged as an error. */
export interface ContractToolSyncReport {
  /** Provider-safe names registered by this run. */
  registered: string[];
  /** Provider-safe names removed because their procedure or contract is gone. */
  removed: string[];
  /** `handTool` declarations that name no registered hand-authored tool. */
  danglingHandTools: Array<{
    pluginId: string;
    procedureKey: string;
    handTool: string;
  }>;
  /** Procedures that could not be projected (malformed meta, name clash). */
  invalid: Array<{ pluginId: string; procedureKey: string; reason: string }>;
  /** `{{tool:...}}` references in descriptions that resolve to no tool. */
  unresolvedPlaceholders: Array<{ toolName: string; reference: string }>;
}

export interface ContractToolSync {
  /** Reconcile the registry with the live contract map. Idempotent. */
  sync(): ContractToolSyncReport;
}

interface ProjectedEntry {
  spec: ProjectedToolSpec;
}

/**
 * Keeps the tool registry in step with the live plugin contract map.
 *
 * Every procedure whose contract declares `ai.effect` becomes a registered tool
 * named `<pluginId>.<procedureKey>` (or its `ai.id` override). `sync()` is
 * safe to call repeatedly: a runtime-installed plugin's procedures appear, an
 * uninstalled plugin's tools are removed, and an unchanged procedure is left
 * alone. Hand-authored tools are never touched: a name clash with one is
 * reported, not overwritten, and a `handTool` reference must name one.
 */
export function createContractToolSync({
  registry,
  getContracts,
  getVersion,
  registryValidators,
  logger,
}: {
  registry: AiToolRegistry;
  /** Validators the generated dry runs use for `registryConfig` fields. */
  registryValidators?: RegistryConfigValidators;
  getContracts: () => ReadonlyMap<string, unknown>;
  /** Current contract version per plugin (default 1). */
  getVersion?: (pluginId: string) => number;
  logger?: Pick<Logger, "error" | "debug">;
}): ContractToolSync {
  /** Tools this sync owns, by provider-safe registry name. */
  const owned = new Map<ToolName, ProjectedEntry>();
  /** `<plugin>.<procedureKey>` aliases of `handTool` hand-authored tools. */
  const coveredAliases = new Set<string>();

  return {
    sync(): ContractToolSyncReport {
      const report: ContractToolSyncReport = {
        registered: [],
        removed: [],
        danglingHandTools: [],
        invalid: [],
        unresolvedPlaceholders: [],
      };
      const collected = collectContractExposures({ contracts: getContracts() });
      report.invalid.push(...collected.invalid);
      const resourceTypes = collectNamedResourceTypes({ contracts: getContracts() });

      // Desired set, keyed by provider-safe name. Two procedures claiming one
      // name is an authoring error: the first wins, the rest are reported.
      const desired = new Map<ToolName, ProjectedToolSpec>();
      for (const spec of collected.projections) {
        let name: ToolName;
        try {
          name = toProviderToolName(projectedToolName(spec));
        } catch (error) {
          report.invalid.push({
            pluginId: spec.pluginId,
            procedureKey: spec.procedureKey,
            reason: extractErrorMessage(error),
          });
          continue;
        }
        if (desired.has(name)) {
          report.invalid.push({
            pluginId: spec.pluginId,
            procedureKey: spec.procedureKey,
            reason: `tool name ${name} is already used by another procedure`,
          });
          continue;
        }
        desired.set(name, spec);
      }

      // Remove what is gone or changed.
      for (const [name, entry] of owned) {
        const next = desired.get(name);
        const unchanged =
          next !== undefined &&
          // A procedure carries its own meta, so the same object means the same
          // exposure; a reloaded plugin yields a new object and re-registers.
          next.procedure === entry.spec.procedure &&
          next.pluginId === entry.spec.pluginId;
        if (unchanged) continue;
        registry.unregister(name);
        owned.delete(name);
        if (!next) report.removed.push(name);
      }

      // Add what is new or changed.
      for (const [name, spec] of desired) {
        if (owned.has(name)) continue;
        if (registry.hasTool(name)) {
          report.invalid.push({
            pluginId: spec.pluginId,
            procedureKey: spec.procedureKey,
            reason: `tool name ${name} clashes with a hand-authored tool`,
          });
          continue;
        }
        try {
          const defaultName = `${spec.pluginId}.${spec.procedureKey}`;
          registry.register(
            buildProjectedTool({
              procedure: spec.procedure,
              pluginId: spec.pluginId,
              procedureKey: spec.procedureKey,
              exposure: spec.exposure,
              apiVersion: getVersion?.(spec.pluginId),
              registryValidators,
              resourceTypes,
            }),
            { aliases: [defaultName], owner: { pluginId: spec.pluginId } },
          );
          owned.set(name, { spec });
          report.registered.push(name);
        } catch (error) {
          report.invalid.push({
            pluginId: spec.pluginId,
            procedureKey: spec.procedureKey,
            reason: extractErrorMessage(error),
          });
        }
      }

      // `handTool` must name a registered, hand-authored (not projected) tool.
      // The covered procedure's own `<plugin>.<procedureKey>` becomes an alias of
      // that tool, so a description written against either spelling resolves.
      for (const stale of coveredAliases) registry.removeAlias(stale);
      coveredAliases.clear();
      for (const declaration of collected.handTools) {
        const target = registry.resolveName(declaration.handTool);
        if (target === undefined || owned.has(target)) {
          report.danglingHandTools.push(declaration);
          continue;
        }
        const alias = `${declaration.pluginId}.${declaration.procedureKey}`;
        if (registry.addAlias({ alias, target })) coveredAliases.add(alias);
      }

      report.unresolvedPlaceholders = registry.finalizeDescriptions();

      for (const item of report.invalid) {
        logger?.error(
          `[ai-backend] cannot expose ${item.pluginId}.${item.procedureKey} as an AI tool: ${item.reason}`,
        );
      }
      for (const item of report.danglingHandTools) {
        logger?.error(
          `[ai-backend] ${item.pluginId}.${item.procedureKey} declares ai.handTool "${item.handTool}" but no such hand-authored tool is registered`,
        );
      }
      for (const item of report.unresolvedPlaceholders) {
        logger?.error(
          `[ai-backend] tool ${item.toolName} description references unknown tool "${item.reference}"`,
        );
      }
      logger?.debug(
        `[ai-backend] contract tool sync: +${report.registered.length} -${report.removed.length}, ${owned.size} projected tool(s)`,
      );
      return report;
    },
  };
}
