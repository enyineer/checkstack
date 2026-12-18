import { createOwnedRegistry } from "@checkstack/backend-api";
import type {
  AiScriptContextCatalog,
  ScriptContextDefinition,
} from "@checkstack/ai-backend-api";

/** The contributed script contexts plus the contribution entry point. */
export interface ScriptContextCatalog extends AiScriptContextCatalog {
  /** Add a context for `owner`; a duplicate id throws, naming both plugins. */
  register(args: {
    context: ScriptContextDefinition;
    owner: { pluginId: string };
  }): void;
}

/**
 * Registry of script contexts. Ids are stored as given ("global" mode): the
 * shipped ids (`healthcheck-script`, ...) are echoed by models in conversations
 * and cannot be re-prefixed. The registry still throws on a duplicate and drops
 * a plugin's contexts when it is uninstalled.
 */
export function createScriptContextCatalog(): ScriptContextCatalog {
  const store = createOwnedRegistry<ScriptContextDefinition>({
    name: "ai.scriptContext",
    idMode: "global",
  });
  return {
    register({ context, owner }) {
      store.register({ owner, definition: context });
    },
    list: () => store.list(),
    get: ({ id }) => store.get(id),
  };
}
