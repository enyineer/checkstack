import {
  createFrontendPlugin,
  extensionScope,
  ShellRightPanelSlot,
} from "@checkstack/frontend-api";
import { defineTourChapters } from "@checkstack/tips-common";
import {
  aiRoutes,
  aiTourContribution,
  pluginMetadata,
  aiAccess,
  AiApi,
} from "@checkstack/ai-common";

const ext = extensionScope({ plugin: pluginMetadata });

/** One editor page for creating and editing a skill. */
const loadSkillEditor = () =>
  import("./pages/SkillEditorPage").then((m) => ({ default: m.SkillEditorPage }));

export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: aiRoutes.routes.chat,
      load: () =>
        import("./pages/ChatPage").then((m) => ({ default: m.ChatPage })),
      gate: { anyRule: [aiAccess.chatUse] },
    },
    {
      route: aiRoutes.routes.memories,
      load: () =>
        import("./pages/MemoriesPage").then((m) => ({
          default: m.MemoriesPage,
        })),
      gate: { anyRule: [aiAccess.memoryRead] },
    },
    {
      route: aiRoutes.routes.skills,
      load: () =>
        import("./pages/SkillsPage").then((m) => ({
          default: m.SkillsPage,
        })),
      gate: { anyRule: [aiAccess.skillRead] },
    },
    {
      route: aiRoutes.routes.createSkill,
      load: loadSkillEditor,
      gate: { procedure: AiApi.contract.createSkill },
    },
    {
      route: aiRoutes.routes.editSkill,
      load: loadSkillEditor,
      gate: { procedure: AiApi.contract.updateSkill },
    },
  ],
  extensions: [
    defineTourChapters({ scope: ext, contribution: aiTourContribution }),
    // The top bar's Assistant toggle opens this right-hand panel (mod+J).
    ext.slot(ShellRightPanelSlot, {
      id: "shell.assistant-panel",
      // The chat itself; the skill picker renders without its read.
      reads: [
        AiApi.contract.listChatIntegrations,
        AiApi.contract.listConversations,
        AiApi.contract.getConversation,
        AiApi.contract.getToolTitles,
      ],
      optionalReads: [AiApi.contract.listSkills],
      metadata: {
        id: "assistant",
        label: "Assistant",
        shortcut: "mod+j",
        gate: { anyRule: [aiAccess.chatUse] },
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
