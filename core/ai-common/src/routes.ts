import { pluginMetadata } from "./plugin-metadata";
import { createRoutes, IaNodes, mergeRoutes } from "@checkstack/common";

/**
 * Route definitions for the AI plugin. The assistant's full view lives at
 * `/assistant`; its memory and skills are Automations pages.
 */
export const aiRoutes = mergeRoutes(
  createRoutes({
    plugin: pluginMetadata,
    mount: "/assistant",
    routes: {
      chat: {
        path: "/",
        // The Assistant is the top bar's right-hand panel (mod+J); this full
        // view is reached from the panel and the palette, not the sidebar.
        ia: {
          parent: IaNodes.automations,
          label: "Assistant",
          order: 1,
          listed: false,
          keywords: ["AI", "chat", "agent"],
        },
        legacy: ["/ai/chat"],
      },
    },
  }),
  createRoutes({
    plugin: pluginMetadata,
    mount: "/automations",
    routes: {
      memories: {
        path: "/assistant/memory",
        ia: {
          parent: IaNodes.automations,
          label: "Assistant memory",
          icon: "Brain",
          order: 2,
          keywords: ["AI", "memories"],
        },
        legacy: ["/ai/memories"],
      },
      skills: {
        path: "/assistant/skills",
        ia: {
          parent: IaNodes.automations,
          label: "Assistant skills",
          icon: "Lightbulb",
          order: 3,
          keywords: ["AI", "skills"],
        },
        legacy: ["/ai/skills"],
      },
      // The full-page skill editors. A skill has no page of its own: the list
      // shows it, and saving goes back there.
      createSkill: {
        path: "/assistant/skills/new",
        ia: { parentRoute: "skills", label: "New skill" },
      },
      editSkill: {
        path: "/assistant/skills/:skillId/edit",
        ia: { parentRoute: "skills", label: "Skill" },
      },
    },
  }),
);
