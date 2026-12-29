import {
  versionedConfigOf,
  type ConfigRegistryValidator,
} from "@checkstack/backend-api";
import { automationActionConfigRegistry } from "@checkstack/automation-common";
import type { ActionRegistry } from "./action-registry";

/**
 * The schemas behind the action configs an automation carries. The assistant
 * reads from them which fields are secrets.
 */
export function createActionConfigValidator({
  actionRegistry,
}: {
  actionRegistry: Pick<ActionRegistry, "getAction" | "getActions">;
}): ConfigRegistryValidator {
  return {
    registry: automationActionConfigRegistry,
    schemaOf: ({ typeId }) => actionRegistry.getAction(typeId)?.config.schema,
    configOf: ({ typeId }) =>
      versionedConfigOf({ config: actionRegistry.getAction(typeId)?.config }),
    typeIds: () =>
      actionRegistry.getActions().map(({ qualifiedId }) => qualifiedId),
  };
}
