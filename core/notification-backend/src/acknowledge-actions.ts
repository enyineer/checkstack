import {
  type NotificationAcknowledgeAction,
  type NotificationAcknowledgeActionExtensionPoint,
} from "@checkstack/backend-api";

export interface AcknowledgeActionRegistry {
  extensionPoint: NotificationAcknowledgeActionExtensionPoint;
  get(id: string): NotificationAcknowledgeAction | undefined;
  list(): NotificationAcknowledgeAction[];
}

export function createAcknowledgeActionRegistry(): AcknowledgeActionRegistry {
  const actions = new Map<string, NotificationAcknowledgeAction>();
  return {
    extensionPoint: {
      registerAction: (action, pluginMetadata) => {
        if (!action.id.startsWith(`${pluginMetadata.pluginId}.`)) {
          throw new Error(
            `Acknowledge action "${action.id}" must be namespaced "${pluginMetadata.pluginId}.<name>"`,
          );
        }
        if (actions.has(action.id)) {
          throw new Error(`Acknowledge action "${action.id}" is already registered`);
        }
        actions.set(action.id, action as NotificationAcknowledgeAction);
      },
    },
    get: (id) => actions.get(id),
    list: () => [...actions.values()],
  };
}
