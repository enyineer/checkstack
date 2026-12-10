import {
  type ExtensionPointFactory,
  type NotificationAcknowledgeAction,
  type NotificationAcknowledgeActionExtensionPoint,
} from "@checkstack/backend-api";

export interface AcknowledgeActionRegistry {
  extensionPoint: ExtensionPointFactory<NotificationAcknowledgeActionExtensionPoint>;
  get(id: string): NotificationAcknowledgeAction | undefined;
  list(): NotificationAcknowledgeAction[];
}

export function createAcknowledgeActionRegistry(): AcknowledgeActionRegistry {
  const actions = new Map<string, NotificationAcknowledgeAction>();
  return {
    extensionPoint: ({ plugin }) => ({
      registerAction: (action) => {
        if (!action.id.startsWith(`${plugin.pluginId}.`)) {
          throw new Error(
            `Acknowledge action "${action.id}" must be namespaced "${plugin.pluginId}.<name>"`,
          );
        }
        if (actions.has(action.id)) {
          throw new Error(`Acknowledge action "${action.id}" is already registered`);
        }
        actions.set(action.id, action as NotificationAcknowledgeAction);
      },
    }),
    get: (id) => actions.get(id),
    list: () => [...actions.values()],
  };
}
