import type { McpWriteToolsPolicy } from "@checkstack/auth-common";
import type { ResolvedGuidanceSection } from "../guidance";
import {
  buildGenericPromptSections,
  DATE_FORMAT_INSTRUCTION,
  renderPromptSection,
  renderPromptText,
} from "../prompt-sections";
import {
  COMPACT_TOOLSET_INSTRUCTION,
  renderGuidanceIndex,
  type McpToolset,
} from "./meta-tools";

const INTRO =
  "Checkstack is a monitoring and automation platform. These tools read and change Checkstack data on behalf of the signed-in user.";

const WRITE_SECTIONS: Record<McpWriteToolsPolicy, string> = {
  all:
    "Tools that create, update, delete or revoke apply immediately when you call " +
    "them. Say what you are about to change before you call one, and do not " +
    "repeat a call that already succeeded.",
  "non-destructive":
    "Tools that create or update apply immediately when you call them. Say what " +
    "you are about to change before you call one, and do not repeat a call that " +
    "already succeeded. Deleting and revoking are turned off on this server.",
  none: "This server is read-only: tools that change data are not available.",
};

/**
 * The `initialize.instructions` text for an MCP client: a short introduction,
 * the platform-wide sections shared with chat and the headless agent
 * (investigation, ids, access scope, untrusted data, tool discovery), the date
 * format, how changes behave under the admin's write policy, how to call tools
 * in the compact toolset, then an INDEX of the domain guidance the principal's
 * tools make relevant.
 *
 * The guidance bodies are deliberately NOT inlined: clients truncate long
 * instructions (Claude Code cut them off mid-guide) and every conversation
 * would pay for every guide. The model reads a guide on demand with
 * `ai_getGuidance`.
 */
export function buildMcpInstructions({
  availableNames,
  guidanceSections,
  resolveName,
  writeTools,
  toolset = "full",
}: {
  /** Provider-safe names of the tools the principal can call over MCP. */
  availableNames: ReadonlySet<string>;
  guidanceSections: readonly ResolvedGuidanceSection[];
  /** Maps any spelling of a tool name to the registered name (or `undefined`). */
  resolveName: (name: string) => string | undefined;
  writeTools: McpWriteToolsPolicy;
  /** The toolset the client connected with (`?toolset=`). */
  toolset?: McpToolset;
}): string {
  const parts = [
    INTRO,
    ...buildGenericPromptSections({ availableNames, resolveName }),
    renderPromptSection({
      section: {
        id: "dates",
        title: "Dates and times",
        body: DATE_FORMAT_INSTRUCTION,
      },
      resolveName,
    }),
    renderPromptSection({
      section: {
        id: "changing-data",
        title: "Changing data",
        body: WRITE_SECTIONS[writeTools],
      },
      resolveName,
    }),
    toolset === "compact" ? COMPACT_TOOLSET_INSTRUCTION : "",
    renderPromptText({
      text: renderGuidanceIndex({ sections: guidanceSections }),
      resolveName,
    }),
  ];
  return parts.filter((part) => part.length > 0).join("\n\n");
}
