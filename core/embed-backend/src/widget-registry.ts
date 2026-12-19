import { createOwnedRegistry } from "@checkstack/backend-api";
import { isQualifiedBy, type PluginMetadata } from "@checkstack/common";
import type { WidgetLifecycle } from "./widget-lifecycle";
import type {
  EmbedWidgetDefinition,
  EmbedWidgetRegistration,
} from "@checkstack/embed-backend-api";

/** A widget as the registry stores it: the definition plus its qualified id. */
export interface RegisteredWidget extends EmbedWidgetDefinition {
  /** `<pluginId>.<localId>`, the id hosts pass back to `resolveWidgetData`. */
  qualifiedId: string;
  /** The plugin that contributed the widget. */
  ownerPluginId: string;
}

/** The registry the platform reads. The contributing plugin's handle is `WidgetExtensionPoint`. */
export interface WidgetRegistry {
  /** Register a widget built with `defineEmbedWidget`. */
  register(args: {
    registration: EmbedWidgetRegistration;
    plugin: PluginMetadata;
  }): void;
  /** Every registered widget. */
  list(): RegisteredWidget[];
  /** One widget by its qualified id. */
  get(qualifiedId: string): RegisteredWidget | undefined;
}

/**
 * Create the widget registry the platform reads. Widget ids are served and
 * persisted qualified (`<pluginId>.<localId>`): the contributor passes an id it
 * qualified itself (it comes from its own definition), and an id without a dot
 * is qualified with the contributing plugin. Either way the registry VERIFIES
 * the namespace is the contributor's, so a plugin cannot register into another
 * plugin's namespace (`healthcheck.health` from any other plugin throws). The
 * optional `dataSource.procedure` provenance must also belong to the
 * contributor. A duplicate id throws naming both plugins; a plugin's widgets
 * leave on uninstall.
 */
export function createWidgetRegistry({
  lifecycle,
}: { lifecycle?: WidgetLifecycle } = {}): WidgetRegistry {
  const registry = createOwnedRegistry<RegisteredWidget>({
    name: "embed.widget",
    idMode: "verify",
    idOf: (widget) => widget.qualifiedId,
    // A plugin was uninstalled: its widgets are gone.
    onRemoved: (entry) => {
      void lifecycle?.deleted({ ids: [entry.id] });
    },
  });
  return {
    register({ registration, plugin }) {
      const qualifiedId = registration.id.includes(".")
        ? registration.id
        : `${plugin.pluginId}.${registration.id}`;
      const procedure = registration.dataSource?.procedure;
      // (A foreign widget id is rejected by the registry below, with its own
      // message, before the provenance check matters.)
      if (
        procedure !== undefined &&
        isQualifiedBy({ id: qualifiedId, pluginId: plugin.pluginId }) &&
        !isQualifiedBy({ id: procedure, pluginId: plugin.pluginId })
      ) {
        throw new Error(
          `Plugin '${plugin.pluginId}' registered embed widget '${qualifiedId}' with dataSource procedure '${procedure}', which belongs to another plugin.`,
        );
      }
      registry.register({
        owner: { pluginId: plugin.pluginId },
        definition: {
          ...registration,
          qualifiedId,
          ownerPluginId: plugin.pluginId,
        },
      });
      void lifecycle?.created({ ids: [qualifiedId] });
    },
    list() {
      return registry.list();
    },
    get(qualifiedId) {
      return registry.get(qualifiedId);
    },
  };
}
