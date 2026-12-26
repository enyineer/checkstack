import type { PluginMetadata } from "@checkstack/common";
import { createOwnedRegistry, enforceConfigBounds } from "@checkstack/backend-api";
import { assertNoSecretTemplatableConflict } from "@checkstack/backend-api/host";
import { validateSecretIds } from "@checkstack/common";
import { strategyCategoryProblem } from "@checkstack/healthcheck-common/host";
import type {
  HealthCheckRegistry,
  HealthCheckStrategy,
  RegisteredStrategy,
  StrategyTemplate,
} from "@checkstack/healthcheck-backend-api";

/**
 * The health-check plugin's registry of every strategy, keyed by
 * `<ownerPluginId>.<strategyId>`. Built on `createOwnedRegistry`, so a duplicate
 * id throws (naming both plugins) and an uninstalled plugin's strategies leave
 * through the generic owned-registry roster: the host has no health-check
 * special case.
 *
 * Implements the read side ({@link HealthCheckRegistry}) handed to other plugins
 * through `healthcheckServices.healthCheckRegistry`. Contribution goes through
 * `healthCheckStrategyExtensionPoint` only.
 */
export class StrategyRegistry implements HealthCheckRegistry {
  private readonly registry = createOwnedRegistry<HealthCheckStrategy>({
    name: "healthcheck.strategy",
    idMode: "prefix",
    validate: ({ definition, id, owner }) => {
      const problem = strategyCategoryProblem({
        category: definition.category,
        categoryLabel: definition.categoryLabel,
        pluginId: owner.pluginId,
      });
      if (problem) {
        throw new Error(
          `Plugin '${owner.pluginId}': health check strategy "${id}" ${problem}`,
        );
      }
      // Load-time guard: secret + templatable on one field is a config error
      // (the two are resolved in separate ordered passes).
      assertNoSecretTemplatableConflict({
        schema: definition.config.schema,
        schemaName: `strategy:${id}`,
      });
      // Load-time guard: every x-secret field must carry a stable, unique
      // x-secret-id (secret({ id })), or its extracted secret would mis-key/orphan.
      validateSecretIds({
        schema: definition.config.schema,
        label: `strategy:${id}`,
      });
      enforceConfigBounds({
        label: `strategy:${id}`,
        schema: definition.config.schema,
      });
    },
  });

  /**
   * Register a strategy for its owning plugin. The strategy ID is stored as
   * `ownerPluginId.strategyId`.
   */
  register({
    strategy,
    owner,
  }: {
    strategy: HealthCheckStrategy;
    owner: PluginMetadata;
  }): void {
    this.registry.register({ owner, definition: strategy });
  }

  /** Remove every strategy a plugin registered (tests; uninstall uses the roster). */
  unregisterByOwner({ pluginId }: { pluginId: string }): string[] {
    return this.registry.unregisterByOwner({ pluginId });
  }

  getStrategy(qualifiedId: string): HealthCheckStrategy | undefined {
    return this.registry.get(qualifiedId);
  }

  getStrategies(): HealthCheckStrategy[] {
    return this.registry.list();
  }

  /** The owner plugin id of a strategy. */
  getOwnerPluginId(qualifiedId: string): string | undefined {
    return this.registry.getEntry(qualifiedId)?.ownerPluginId;
  }

  /** Every strategy with its metadata, in registration order. */
  getStrategiesWithMeta(): RegisteredStrategy[] {
    return this.registry.entries().map((entry) => ({
      strategy: entry.definition,
      ownerPluginId: entry.ownerPluginId,
      qualifiedId: entry.id,
    }));
  }
}

/** One contribution of templates to a strategy. */
interface TemplateContribution {
  /** Qualified id of the strategy the templates are offered for. */
  strategyId: string;
  /** Distinguishes two contributions of one plugin to one strategy. */
  slot: number;
  templates: ReadonlyArray<StrategyTemplate>;
}

/**
 * Templates plugins contribute to strategies they do not own (an Elasticsearch
 * preset for the HTTP strategy). An owned registry, so uninstalling the
 * contributing plugin withdraws its templates through the host's generic
 * roster with no health-check special case.
 */
export class StrategyTemplateStore {
  private nextSlot = 0;
  private readonly registry = createOwnedRegistry<TemplateContribution>({
    name: "healthcheck.template",
    idMode: "prefix",
    idOf: (contribution) => `${contribution.strategyId}#${contribution.slot}`,
  });

  /** Offer templates for a strategy on behalf of `owner`. */
  register({
    strategyId,
    templates,
    owner,
  }: {
    strategyId: string;
    templates: ReadonlyArray<StrategyTemplate>;
    owner: PluginMetadata;
  }): void {
    this.registry.register({
      owner,
      definition: { strategyId, slot: this.nextSlot++, templates },
    });
  }

  /**
   * The templates contributed for a strategy, in registration order. A
   * template whose id the strategy already has (or an earlier contribution
   * used) is skipped, so ids stay unique within the strategy.
   */
  templatesFor({
    strategyId,
    takenIds = [],
  }: {
    strategyId: string;
    takenIds?: ReadonlyArray<string>;
  }): StrategyTemplate[] {
    const seen = new Set(takenIds);
    const contributed: StrategyTemplate[] = [];
    for (const contribution of this.registry.list()) {
      if (contribution.strategyId !== strategyId) continue;
      for (const template of contribution.templates) {
        if (seen.has(template.id)) continue;
        seen.add(template.id);
        contributed.push(template);
      }
    }
    return contributed;
  }
}
