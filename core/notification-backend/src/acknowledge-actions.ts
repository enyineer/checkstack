import { type NotificationAcknowledgeAction, type NotificationAcknowledgeActionExtensionPoint } from "@checkstack/notification-backend-api";
import { createOwnedRegistry, type ExtensionPointFactory } from "@checkstack/backend-api";

export interface AcknowledgeActionRegistry {
  extensionPoint: ExtensionPointFactory<NotificationAcknowledgeActionExtensionPoint>;
  get(id: string): NotificationAcknowledgeAction | undefined;
  list(): NotificationAcknowledgeAction[];
}

/**
 * Built on `createOwnedRegistry` (`"verify"`: an action id is `<pluginId>.<name>`
 * of the CONTRIBUTING plugin): a duplicate throws naming both plugins, and an
 * uninstalled plugin's actions are removed.
 */
export function createAcknowledgeActionRegistry(): AcknowledgeActionRegistry {
  const actions = createOwnedRegistry<NotificationAcknowledgeAction>({
    name: "notification.acknowledge-action",
    idMode: "verify",
  });
  return {
    extensionPoint: ({ plugin }) => ({
      register: (action) => {
        actions.register({
          owner: plugin,
          definition: action as NotificationAcknowledgeAction,
        });
      },
    }),
    get: (id) => actions.get(id),
    list: () => actions.list(),
  };
}
