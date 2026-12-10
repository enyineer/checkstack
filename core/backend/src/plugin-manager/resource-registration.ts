import {
  deriveResourceCapabilities,
  type AccessRule,
  type CapabilityDefinition,
  type PluginMetadata,
  type ResourceAccessRule,
  type ResourceDefinition,
  type ResourceType,
  type ResourceLevels,
} from "@checkstack/common";
import type {
  RegisterResourceOptions,
  ResourceRegistration,
  ResourceResolverRegistry,
  ResourceRuntime,
} from "@checkstack/backend-api";

/**
 * The level-independent view of a resource the registrar needs. A resource's
 * `Levels` only decide whether `rules.operate` exists, so the view keeps
 * `operate` optional instead of casting the definition to the default levels.
 */
interface ResourceView {
  type: ResourceType;
  noun: string;
  labelPlural: string;
  allRules: readonly ResourceAccessRule[];
  rules: {
    read: ResourceAccessRule;
    operate?: ResourceAccessRule;
    manage: ResourceAccessRule;
  };
}

function resourceView<Levels extends ResourceLevels>(
  resource: ResourceDefinition<Levels>,
): ResourceView {
  const rules: ResourceView["rules"] = resource.rules;
  return {
    type: resource.type,
    noun: resource.noun,
    labelPlural: resource.labelPlural,
    allRules: resource.allRules,
    rules,
  };
}

interface RegisteredResource {
  resource: ResourceView;
  options: RegisterResourceOptions;
  runtime: ResourceRuntime | undefined;
}

/**
 * Per-plugin bookkeeping behind `env.registerResource`, shared by both plugin
 * loaders so a resource behaves identically however its plugin is loaded.
 *
 * - `registerResource` registers the resource's rules immediately and records it.
 * - `wrapInit` binds the shared resolver registry before the plugin's `init`
 *   runs and, once `init` has finished, publishes each resource's resolver and
 *   inheritance edge, failing the boot when a declared edge got no link lookups.
 * - `finalize` (after `register()` returned) derives default capabilities for
 *   the rules no declared capability claims.
 */
export function createResourceRegistrar({
  metadata,
  registerAccessRules,
  registerCapabilities,
  getResolverRegistry,
}: {
  metadata: Pick<PluginMetadata, "pluginId" | "title">;
  registerAccessRules: (rules: AccessRule[]) => void;
  /** Appends already-owned capabilities to the registry (no ownership re-check needed). */
  registerCapabilities: (capabilities: readonly CapabilityDefinition[]) => void;
  getResolverRegistry: () => Promise<ResourceResolverRegistry>;
}) {
  const { pluginId } = metadata;
  const resources = new Map<string, RegisteredResource>();
  const declaredRuleIds = new Set<string>();
  let resolverRegistry: ResourceResolverRegistry | undefined;

  const registry = (): ResourceResolverRegistry => {
    if (!resolverRegistry) {
      throw new Error(
        `Plugin "${pluginId}" used a resource registration before its init started; call provide() / linksChanged() from init().`,
      );
    }
    return resolverRegistry;
  };

  return {
    /** Remember the rules of a capability the plugin declared itself. */
    noteDeclaredCapabilities(capabilities: readonly CapabilityDefinition[]) {
      for (const capability of capabilities) {
        for (const ruleId of capability.ruleIds) declaredRuleIds.add(ruleId);
      }
    },

    registerResource<Levels extends ResourceLevels>(
      resource: ResourceDefinition<Levels>,
      options: RegisterResourceOptions = {},
    ): ResourceRegistration {
      if (resource.pluginId !== pluginId) {
        throw new Error(
          `Plugin "${pluginId}" tried to register resource "${resource.type}" owned by "${resource.pluginId}".`,
        );
      }
      if (resources.has(resource.type)) {
        throw new Error(
          `Plugin "${pluginId}" registered resource "${resource.type}" twice.`,
        );
      }
      const entry: RegisteredResource = {
        resource: resourceView(resource),
        options,
        runtime: undefined,
      };
      resources.set(resource.type, entry);
      registerAccessRules([...resource.allRules]);
      return {
        provide: (runtime) => {
          if (!resolverRegistry) {
            throw new Error(
              `Plugin "${pluginId}": provide() for resource "${resource.type}" must be called from init().`,
            );
          }
          // Merge so `resolver` and `links` may be provided separately.
          entry.runtime = { ...entry.runtime, ...runtime };
          publish({ entry, target: resolverRegistry });
        },
        linksChanged: () =>
          registry().inheritance.linksChanged({ childType: resource.type }),
      };
    },

    /**
     * Wrap the plugin's `init`: bind the registry first, then verify every
     * declared inheritance edge was completed.
     */
    wrapInit<Args extends unknown[], R>(
      init: (...args: Args) => Promise<R>,
    ): (...args: Args) => Promise<R> {
      return async (...args: Args) => {
        if (resources.size > 0) resolverRegistry = await getResolverRegistry();
        const result = await init(...args);
        for (const entry of resources.values()) {
          if (entry.options.inherits && !entry.runtime?.links) {
            throw new Error(
              `Plugin "${pluginId}" registered resource "${entry.resource.type}" with inherits but never supplied links via provide({ links }).`,
            );
          }
        }
        return result;
      };
    },

    /** Derive default capabilities for rules no declared capability claims. */
    finalize() {
      for (const { resource } of resources.values()) {
        const rules = resource.allRules.map((rule) =>
          rule.qualifiedId,
        );
        const claimed = rules.filter((id) => declaredRuleIds.has(id));
        if (claimed.length === rules.length) continue;
        if (claimed.length > 0) {
          throw new Error(
            `Plugin "${pluginId}" declares capabilities for only some rules of resource "${resource.type}" (claimed: ${claimed.join(", ")}). Claim every level in a declared capability, or none to get the derived defaults.`,
          );
        }
        registerCapabilities(
          deriveResourceCapabilities({
            pluginMetadata: metadata,
            resource: {
              noun: resource.noun,
              labelPlural: resource.labelPlural,
              rules: resource.rules,
            },
          }),
        );
      }
    },
  };
}

function publish({
  entry,
  target,
}: {
  entry: RegisteredResource;
  target: ResourceResolverRegistry;
}): void {
  const { resource, options, runtime } = entry;
  if (runtime?.resolver) {
    target.register(resource.type, {
      ...runtime.resolver,
      readAccessRuleId: resource.rules.read.qualifiedId,
    });
  }
  if (options.inherits && runtime?.links) {
    target.inheritance.register({
      childType: resource.type,
      parentType: parentTypeOf({ parent: options.inherits.parent }),
      kind: options.inherits.kind,
      ...runtime.links,
    });
  }
}

/** The qualified resource type of an `inherits.parent` (a definition or a branded type). */
function parentTypeOf({
  parent,
}: {
  parent: ResourceDefinition | ResourceType;
}): ResourceType {
  return typeof parent === "string" ? parent : parent.type;
}
