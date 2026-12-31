import type { AiSkillResolver } from "@checkstack/ai-backend-api";
import type { AiSkillRegistry } from "./skill-registry";
import type { AiSkillStore } from "./skill-store";

export function createAiSkillResolver({
  registry,
  store,
}: {
  registry: AiSkillRegistry;
  store: AiSkillStore;
}): AiSkillResolver {
  return {
    async list(target) {
      const all = [...registry.list(), ...(await store.list())];
      if (!target) return all;
      return all.filter((skill) => skill.targets.includes(target));
    },

    async resolve(id) {
      const builtin = registry.list().find((s) => s.id === id);
      if (builtin) return builtin;
      return store.findById(id);
    },
  };
}
