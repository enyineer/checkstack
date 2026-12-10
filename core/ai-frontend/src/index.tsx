import {
  createFrontendPlugin,
  extensionScope,
  ShellRightPanelSlot,
} from "@checkstack/frontend-api";
import { aiRoutes, pluginMetadata, aiAccess } from "@checkstack/ai-common";
import { Brain, Lightbulb } from "lucide-react";

const ext = extensionScope(pluginMetadata);

export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: aiRoutes.routes.chat,
      load: () =>
        import("./pages/ChatPage").then((m) => ({ default: m.ChatPage })),
      accessRule: aiAccess.chatUse,
    },
    {
      route: aiRoutes.routes.memories,
      load: () =>
        import("./pages/MemoriesPage").then((m) => ({
          default: m.MemoriesPage,
        })),
      accessRule: aiAccess.memoryRead,
      nav: {
        icon: Brain,
      },
    },
    {
      route: aiRoutes.routes.skills,
      load: () =>
        import("./pages/SkillsPage").then((m) => ({
          default: m.SkillsPage,
        })),
      accessRule: aiAccess.skillRead,
      nav: {
        icon: Lightbulb,
      },
    },
  ],
  extensions: [
    // The top bar's Assistant toggle opens this right-hand panel (mod+J).
    ext.slot(ShellRightPanelSlot, {
      id: "shell.assistant-panel",
      metadata: {
        id: "assistant",
        label: "Assistant",
        shortcut: "mod+j",
        accessRule: aiAccess.chatUse,
      },
      load: () =>
        import("./components/AssistantPanel").then((m) => ({
          default: m.AssistantPanel,
        })),
    }),
  ],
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
export {
  getPendingAssistantRequest,
  clearAssistantRequest,
} from "./lib/assistant-request";
export {
  useOpenAssistant,
  type AssistantRequest,
  type AssistantContextBlock,
} from "./open-assistant";

export type { SystemMemoryButtonProps } from "./components/SystemMemoryButton";
