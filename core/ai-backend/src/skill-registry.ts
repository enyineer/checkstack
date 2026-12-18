import { createOwnedRegistry } from "@checkstack/backend-api";
import {
  qualifyId,
  resolveText,
  type PluginMetadata,
} from "@checkstack/common";
import {
  AiSkillSchema,
  type AiSkill,
  type AiSkillDefinitionInput,
} from "@checkstack/ai-common";

/**
 * In-memory registry of BUILTIN skills contributed by core + plugins through
 * `aiSkillExtensionPoint`. Deterministic + rebuilt identically on every pod
 * (derived code, no shared-state concern). User-authored skills live in the
 * `ai_skill` table, not here; the resolver merges the two.
 */
export interface AiSkillRegistry {
  register(args: {
    skill: AiSkillDefinitionInput;
    plugin: Pick<PluginMetadata, "pluginId">;
  }): void;
  list(): AiSkill[];
}

export function createAiSkillRegistry(): AiSkillRegistry {
  // Ids are `<pluginId>.<localId>` ("verify" mode): a local id is qualified
  // here, and a dotted id must already be in the contributing plugin's own
  // namespace, so a plugin cannot squat another plugin's skill ids (automation
  // configs reference them). A duplicate throws naming both plugins and a
  // plugin's skills leave with it on uninstall.
  const store = createOwnedRegistry<AiSkill>({
    name: "ai.skill",
    idMode: "verify",
  });

  return {
    register({ skill, plugin }) {
      const qualifiedId = skill.id.includes(".")
        ? skill.id
        : qualifyId({ pluginId: plugin.pluginId, localId: skill.id });
      // Parse to normalize + stamp source/pluginId, resolve the translatable
      // name/description to the plain strings the picker shows, and reject a
      // malformed builtin at registration time.
      const normalized = AiSkillSchema.parse({
        ...skill,
        name: resolveText(skill.name),
        description: resolveText(skill.description),
        id: qualifiedId,
        source: "builtin",
        pluginId: plugin.pluginId,
      });
      store.register({ owner: plugin, definition: normalized });
    },

    list() {
      return store.list();
    },
  };
}
