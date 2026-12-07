import { createRoutes, IaNodes, mergeRoutes } from "@checkstack/common";

/**
 * Route definitions for the AI plugin. The assistant's full view lives at
 * `/assistant`; its memory and skills are Automations pages.
 */
export const aiRoutes = mergeRoutes(
  createRoutes(
    "ai",
    {
      chat: {
        path: "/",
        ia: {
          parent: IaNodes.automations,
          label: "Assistant",
          order: 1,
          keywords: ["AI", "chat", "agent"],
        },
        legacy: ["/ai/chat"],
      },
    },
    { mount: "/assistant" },
  ),
  createRoutes(
    "ai",
    {
      memories: {
        path: "/assistant/memory",
        ia: {
          parent: IaNodes.automations,
          label: "Assistant memory",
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
          order: 3,
          keywords: ["AI", "skills"],
        },
        legacy: ["/ai/skills"],
      },
    },
    { mount: "/automations" },
  ),
);
