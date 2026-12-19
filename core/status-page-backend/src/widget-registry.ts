import { createOwnedRegistry } from "@checkstack/backend-api";
import {
  resolveText,
  type PluginMetadata,
} from "@checkstack/common";
import type {
  WidgetTypeDefinition,
  WidgetTypeRegistration,
} from "@checkstack/status-page-backend-api";
import {
  isWidgetNamespaceAliasAllowed,
  type SubscriptionCategoryDescriptor,
} from "@checkstack/status-page-common";

/** A widget type as the registry stores it: the definition plus its qualified id. */
export interface RegisteredWidgetType extends WidgetTypeDefinition {
  /** `<namespace>.<id>`, the id persisted in page layouts. */
  qualifiedId: string;
  /** The plugin that contributed the widget type. */
  ownerPluginId: string;
}

/**
 * The registry the status-page platform reads. The contributing plugin's handle
 * is `StatusWidgetTypeExtensionPoint`; this interface is the implementation
 * side and is not part of the plugin-facing contract.
 */
export interface WidgetTypeRegistry {
  register(args: {
    definition: WidgetTypeRegistration;
    pluginMetadata: PluginMetadata;
  }): void;
  get(qualifiedId: string): RegisteredWidgetType | undefined;
  list(): RegisteredWidgetType[];
  /**
   * The subscriber categories the registered widgets declare, qualified with
   * their owning plugin id and deduped. A category id is
   * `<ownerPluginId>.<local id>`.
   */
  listSubscriptionCategories(): Array<
    SubscriptionCategoryDescriptor & { ownerPluginId: string }
  >;
}

/** The qualified subscriber category id a widget feeds, if it declares one. */
export function subscriptionCategoryIdOf({
  widget,
}: {
  widget: Pick<RegisteredWidgetType, "subscriptionCategory" | "ownerPluginId">;
}): string | undefined {
  return widget.subscriptionCategory
    ? `${widget.ownerPluginId}.${widget.subscriptionCategory.id}`
    : undefined;
}

/** The subscriber category a notification from `sourcePluginId` belongs to, if any widget declares one. */
export function subscriptionCategoryForSource({
  categories,
  sourcePluginId,
}: {
  categories: ReadonlyArray<{ id: string; ownerPluginId: string }>;
  sourcePluginId: string;
}): string | null {
  return categories.find((c) => c.ownerPluginId === sourcePluginId)?.id ?? null;
}

/** An npm package name (`name` or `@scope/name`), the only valid `rendererRemote`. */
const RENDERER_REMOTE_PATTERN = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;

export function createWidgetTypeRegistry(): WidgetTypeRegistry {
  const registry = createOwnedRegistry<RegisteredWidgetType>({
    name: "statuspage.widgetType",
    // Persisted ids are `<namespace>.<id>`; the contributor's plugin id (or a
    // declared alias) must be the namespace, so no plugin can register into
    // another plugin's namespace.
    idMode: "verify",
    idOf: (definition) => definition.qualifiedId,
  });
  return {
    register({ definition, pluginMetadata }) {
      if (
        definition.rendererRemote !== undefined &&
        !RENDERER_REMOTE_PATTERN.test(definition.rendererRemote)
      ) {
        throw new Error(
          `Plugin '${pluginMetadata.pluginId}' registered status-page widget '${definition.id}' with rendererRemote '${definition.rendererRemote}', which is not an npm package name.`,
        );
      }
      const namespace = definition.idNamespace ?? pluginMetadata.pluginId;
      const foreign = namespace !== pluginMetadata.pluginId;
      if (
        foreign &&
        !isWidgetNamespaceAliasAllowed({
          namespace,
          pluginId: pluginMetadata.pluginId,
        })
      ) {
        throw new Error(
          `Plugin '${pluginMetadata.pluginId}' may not register status-page widget '${definition.id}' under the namespace '${namespace}': it is not on the declared alias list (WIDGET_ID_NAMESPACE_ALIASES).`,
        );
      }
      registry.register({
        owner: { pluginId: pluginMetadata.pluginId },
        definition: {
          ...definition,
          qualifiedId: `${namespace}.${definition.id}`,
          ownerPluginId: pluginMetadata.pluginId,
        },
        allowedNamespaces: foreign ? [namespace] : [],
      });
    },
    get(qualifiedId) {
      return registry.get(qualifiedId);
    },
    list() {
      return registry.list();
    },
    listSubscriptionCategories() {
      const byId = new Map<
        string,
        SubscriptionCategoryDescriptor & { ownerPluginId: string }
      >();
      for (const widget of registry.list()) {
        const id = subscriptionCategoryIdOf({ widget });
        if (id === undefined || !widget.subscriptionCategory) continue;
        if (byId.has(id)) continue;
        byId.set(id, {
          id,
          label: resolveText(widget.subscriptionCategory.label),
          defaultEnabled: widget.subscriptionCategory.defaultEnabled ?? true,
          ownerPluginId: widget.ownerPluginId,
        });
      }
      return [...byId.values()];
    },
  };
}
