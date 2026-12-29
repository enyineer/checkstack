import { pluginError } from "@checkstack/common/host";
import { type ResourceResolverRegistry } from "@checkstack/backend-api/host";
import {
  type AccessRule,
  type CapabilityDefinition,
  type PluginMetadata,
  type ResourceAccessRule,
  type ResourceDefinition,
  type ResourceType,
  type ResourceLevels,
} from "@checkstack/common";
import { deriveResourceCapabilities } from "@checkstack/common/host";
import type {
  RegisterResourceOptions,
  ResourceRegistration,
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
      throw pluginError({ code: "CSP407", message: `Plugin "${pluginId}" used a resource registration before its init started; call provide() / linksChanged() / beforeLinksChange() from init().` });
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
        throw pluginError({ code: "CSP406", message: `Plugin "${pluginId}" tried to register resource "${resource.type}" owned by "${resource.pluginId}".` });
      }
      if (resources.has(resource.type)) {
        throw pluginError({ code: "CSP405", message: `Plugin "${pluginId}" registered resource "${resource.type}" twice.` });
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
            throw pluginError({ code: "CSP407", message: `Plugin "${pluginId}": provide() for resource "${resource.type}" must be called from init().` });
          }
          // Merge so `resolver` and `links` may be provided separately.
          entry.runtime = { ...entry.runtime, ...runtime };
          // Publish only what THIS call supplied: a part provided twice is a
          // duplicate registration (the registries throw), not a replacement.
          publish({
            entry,
            incoming: runtime,
            owner: { pluginId },
            target: resolverRegistry,
          });
        },
        linksChanged: () =>
          registry().inheritance.linksChanged({ childType: resource.type }),
        beforeLinksChange: ({ id, parentIds }) =>
          registry().inheritance.beforeLinksChange({
            childType: resource.type,
            childId: id,
            parentIds,
          }),
        beforeLeave: ({ container, ids }) =>
          registry().inheritance.beforeParentsLeave({
            parentType: resource.type,
            container,
            parentIds: ids,
          }),
        regrouped: () =>
          registry().inheritance.parentsRegrouped({ parentType: resource.type }),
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
            throw pluginError({ code: "CSP408", message: `Plugin "${pluginId}" registered resource "${entry.resource.type}" with inherits but never supplied links via provide({ links }).` });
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
          throw pluginError({ code: "CSP409", message: `Plugin "${pluginId}" declares capabilities for only some rules of resource "${resource.type}" (claimed: ${claimed.join(", ")}). Claim every level in a declared capability, or none to get the derived defaults.` });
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
  incoming,
  owner,
  target,
}: {
  entry: RegisteredResource;
  /** What the current `provide()` call supplied. */
  incoming: NonNullable<RegisteredResource["runtime"]>;
  owner: { pluginId: string };
  target: ResourceResolverRegistry;
}): void {
  const { resource, options } = entry;
  if (incoming.resolver) {
    target.register({
      resourceType: resource.type,
      resolver: {
        ...incoming.resolver,
        readAccess: resource.rules.read,
      },
      owner,
    });
  }
  if (options.inherits && incoming.links) {
    target.inheritance.register({
      edge: {
        childType: resource.type,
        parentType: parentTypeOf({ parent: options.inherits.parent }),
        kind: options.inherits.kind,
        ...incoming.links,
      },
      owner,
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
