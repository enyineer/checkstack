import { createFrontendPlugin, NavGroups } from "@checkstack/frontend-api";
import { aiRoutes, pluginMetadata, aiAccess } from "@checkstack/ai-common";
import { Sparkles, Brain, Lightbulb } from "lucide-react";

export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: aiRoutes.routes.chat,
      load: () =>
        import("./pages/ChatPage").then((m) => ({ default: m.ChatPage })),
      title: "AI assistant",
      accessRule: aiAccess.chatUse,
      nav: {
        group: NavGroups.automation,
        order: 1,
        icon: Sparkles,
      },
    },
    {
      route: aiRoutes.routes.memories,
      load: () =>
        import("./pages/MemoriesPage").then((m) => ({
          default: m.MemoriesPage,
        })),
      title: "Assistant memory",
      accessRule: aiAccess.memoryRead,
      nav: {
        group: NavGroups.automation,
        order: 2,
        icon: Brain,
      },
    },
    {
      route: aiRoutes.routes.skills,
      load: () =>
        import("./pages/SkillsPage").then((m) => ({
          default: m.SkillsPage,
        })),
      title: "AI skills",
      accessRule: aiAccess.skillRead,
      nav: {
        group: NavGroups.automation,
        order: 3,
        icon: Lightbulb,
      },
    },
  ],
  apis: [],
});

/**
 * Lazily loads the permission-gated "Assistant Memories" button for one system
 * (opens a Sheet listing the memories saved about it; hidden for users without
 * `ai.memory.read`). The AI platform does NOT mount it anywhere itself: the
 * plugin that owns the system detail page (catalog) mounts it in its own slot,
 * so ai-frontend never imports a domain package. Returned as a loader so the
 * button and its memory list stay code-split.
 */
export const loadSystemMemoryButton = () =>
  import("./components/SystemMemoryButton").then((m) => ({
    default: m.SystemMemoryButton,
  }));
export type { SystemMemoryButtonProps } from "./components/SystemMemoryButton";
