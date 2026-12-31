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
    owner: { pluginId: string; firstParty?: boolean };
  }): void;
}

/**
 * Registry of script contexts. The shipped ids (`healthcheck-script`, ...) are
 * echoed by models in conversations, so they stay as they are; a plugin's own
 * context is `<pluginId>.<id>`.
 */
export function createScriptContextCatalog(): ScriptContextCatalog {
  const store = createOwnedRegistry<ScriptContextDefinition>({
    name: "ai.scriptContext",
    idMode: "legacy",
  });
  return {
    register({ context, owner }) {
      store.register({ owner, definition: context });
    },
    list: () => store.list(),
    get: ({ id }) => store.get(id),
  };
}
