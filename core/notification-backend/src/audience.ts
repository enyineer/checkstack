import {
  createOwnedRegistry,
  type ExtensionPointFactory,
} from "@checkstack/backend-api";
import {
  type NotificationAudienceExtensionPoint,
  type NotificationAudienceSink,
} from "@checkstack/notification-backend-api";

export interface NotificationAudienceRegistry {
  extensionPoint: ExtensionPointFactory<NotificationAudienceExtensionPoint>;
  /** The registered sinks, read by the dispatch path. */
  list(): NotificationAudienceSink[];
}

/**
 * In-process registry of audience sinks. Built on `createOwnedRegistry` keyed by
 * the sink's id (`prefix`: `<pluginId>.<id>`): a second sink with the same id
 * throws naming both plugins, and an uninstalled plugin's sinks stop receiving
 * notifications. The stored sink carries its QUALIFIED id, which is what the
 * dispatch claims and the failure logs name.
 */
export function createNotificationAudienceRegistry(): NotificationAudienceRegistry {
  const sinks = createOwnedRegistry<NotificationAudienceSink>({
    name: "notification.audience",
    idMode: "prefix",
  });
  return {
    extensionPoint: ({ plugin }) => ({
      register: (sink) => {
        sinks.register({ owner: plugin, definition: sink });
      },
    }),
    // Served with the qualified id: it is what claims and logs identify a sink by.
    list: () =>
      sinks.entries().map((entry) => ({ ...entry.definition, id: entry.id })),
  };
}
