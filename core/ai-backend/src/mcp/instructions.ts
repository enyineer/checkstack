import type { McpWriteToolsPolicy } from "@checkstack/auth-common";
import type { ResolvedGuidanceSection } from "../guidance";
import {
  buildGenericPromptSections,
  DATE_FORMAT_INSTRUCTION,
  GENERIC_PROMPT_SECTIONS,
  isPromptSectionAvailable,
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
    "already succeeded. Deleting and revoking are turned off for this connection.",
  none: "This connection is read-only: tools that change data are not available.",
};

/**
 * `initialize.instructions` is a SHORT INDEX: clients truncate long
 * instructions (the MCP spec leaves the limit to the client; some cut at 4096
 * characters), and every conversation pays for every character. Detail lives in
 * `ai_getGuidance` topics. Tests keep the worst case under this budget.
 */
export const MCP_INSTRUCTIONS_BUDGET = 3000;

/** The id of the guide that holds the full text behind the short sections. */
export const WORKING_RULES_GUIDE_ID = "platform.working-rules";

/** Short form of the date rule for the instructions; the guide has the full one. */
const DATE_COMPACT_INSTRUCTION =
  "Write date-time arguments as RFC 3339 with an explicit timezone offset " +
  '(for example "2026-07-01T22:00:00+02:00"). Zone-less values are rejected.';

/**
 * The full text of the sections the instructions shorten (finding tools,
 * investigating, ids), plus the date rule, served as one `ai_getGuidance` topic. `undefined`
 * when the principal has none of those sections, so the guide is never listed
 * without content.
 */
export function buildWorkingRulesGuide({
  availableNames,
  resolveName,
}: {
  availableNames: ReadonlySet<string>;
  resolveName: (name: string) => string | undefined;
}): ResolvedGuidanceSection | undefined {
  const shortened = GENERIC_PROMPT_SECTIONS.filter(
    (section) =>
      section.compactBody !== undefined &&
      isPromptSectionAvailable({ section, availableNames, resolveName }),
  );
  // Only principals with the tool-bound sections (finding tools, investigating)
  // get the guide; one that only shortens the id rule is not worth a tool.
  if (!shortened.some((section) => section.tools?.length)) return undefined;
  const parts = [
    ...shortened.map((section) =>
      renderPromptSection({ section, resolveName }),
    ),
    `## Dates and times\n${DATE_FORMAT_INSTRUCTION}`,
  ];
  return {
    id: WORKING_RULES_GUIDE_ID,
    title: "Full rules for finding tools, investigating, ids and dates",
    body: parts.join("\n\n"),
  };
}

/** The guidance sections plus the working-rules guide, when it applies. */
export function withWorkingRulesGuide({
  sections,
  availableNames,
  resolveName,
}: {
  sections: readonly ResolvedGuidanceSection[];
  availableNames: ReadonlySet<string>;
  resolveName: (name: string) => string | undefined;
}): ResolvedGuidanceSection[] {
  const guide = buildWorkingRulesGuide({ availableNames, resolveName });
  return guide ? [...sections, guide] : [...sections];
}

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
    ...buildGenericPromptSections({ availableNames, resolveName, compact: true }),
    renderPromptSection({
      section: {
        id: "dates",
        title: "Dates and times",
        body: DATE_COMPACT_INSTRUCTION,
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
