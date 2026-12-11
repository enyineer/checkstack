import { z } from "zod";
import { toInputJsonSchema } from "@checkstack/backend-api";
import {
  MCP_TOOLSET_PARAM,
  mcpToolsetSchema,
  type McpToolset,
} from "@checkstack/auth-common";
import type { ResolvedGuidanceSection } from "../guidance";
import type { McpToolDescriptor } from "./tool-descriptor";

/**
 * MCP-only meta tools. They exist only on the MCP transport (the server answers
 * them itself, they are not in the AI tool registry) and keep an MCP client's
 * context small:
 *
 * - `ai_getGuidance` serves the domain guidance sections on demand, instead of
 *   inlining every one of them into `initialize.instructions` (which clients
 *   truncate, and which every conversation would pay for).
 * - `ai_callTool` / `ai_callWriteTool` are the gateway of the COMPACT toolset:
 *   the client lists only the core tools plus these, finds the rest with
 *   `ai_findTools` and calls them through the gateway. A call through the
 *   gateway re-enters the normal `tools/call` path for the target tool, so the
 *   resolver gate, the write policy, the budget, validation, audit and
 *   propose/apply all apply exactly as for a direct call.
 */

export const GET_GUIDANCE_TOOL_NAME = "ai_getGuidance";
export const CALL_TOOL_NAME = "ai_callTool";
export const CALL_WRITE_TOOL_NAME = "ai_callWriteTool";

export type { McpToolset } from "@checkstack/auth-common";

/**
 * The toolset a request asks for: `?toolset=compact` selects the compact
 * gateway toolset; anything else (absent, unknown) is the full toolset.
 */
export function resolveMcpToolset({ url }: { url: string }): McpToolset {
  try {
    const parsed = mcpToolsetSchema.safeParse(
      new URL(url).searchParams.get(MCP_TOOLSET_PARAM),
    );
    return parsed.success ? parsed.data : "full";
  } catch {
    return "full";
  }
}

export const GetGuidanceInputSchema = z.object({
  topic: z
    .string()
    .min(1)
    .describe("The guide id, exactly as the server instructions list it."),
});

export const CallToolInputSchema = z.object({
  name: z
    .string()
    .min(1)
    .describe("The exact tool name, as ai_findTools returned it."),
  arguments: z
    .record(z.string(), z.unknown())
    .default({})
    .describe("The tool's arguments, shaped to the inputSchema ai_findTools returned."),
});

/** The `tools/list` entry of `ai_getGuidance`. */
export function describeGetGuidanceTool(): McpToolDescriptor {
  return {
    name: GET_GUIDANCE_TOOL_NAME,
    title: "Get a task guide",
    description:
      "Read a Checkstack task guide: the tool chain, best practices and common " +
      "mistakes for a task such as building an automation or a dashboard. The " +
      "server instructions list the guide ids; read the matching guide before " +
      "you start that task.",
    inputSchema: toInputJsonSchema(GetGuidanceInputSchema),
    annotations: {
      title: "Get a task guide",
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  };
}

/** The `tools/list` entries of the compact-toolset gateway. */
export function describeGatewayTools({
  includeWrite,
}: {
  includeWrite: boolean;
}): McpToolDescriptor[] {
  const inputSchema = toInputJsonSchema(CallToolInputSchema);
  const read: McpToolDescriptor = {
    name: CALL_TOOL_NAME,
    title: "Call a read tool",
    description:
      "Call a Checkstack tool that only reads data, by name. Find the tool and " +
      "its inputSchema with ai_findTools first, then pass its exact name and " +
      "arguments. Tools that change data go through ai_callWriteTool instead.",
    inputSchema,
    annotations: {
      title: "Call a read tool",
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  };
  if (!includeWrite) return [read];
  const write: McpToolDescriptor = {
    name: CALL_WRITE_TOOL_NAME,
    title: "Call a tool that changes data",
    description:
      "Call a Checkstack tool that creates, updates or deletes data, by name. " +
      "Find the tool and its inputSchema with ai_findTools first, then pass its " +
      "exact name and arguments. The change applies immediately, so say what " +
      "you are about to change first. Read-only tools go through ai_callTool.",
    inputSchema,
    annotations: {
      title: "Call a tool that changes data",
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    },
  };
  return [read, write];
}

/**
 * The instructions block that replaces the inlined guidance bodies: one line
 * per guide, so the model knows a guide exists and when to read it.
 */
export function renderGuidanceIndex({
  sections,
}: {
  sections: readonly ResolvedGuidanceSection[];
}): string {
  if (sections.length === 0) return "";
  const lines = sections.map(
    // Plain ids (no backticks): the index is the part of the instructions that
    // grows with every guide, and clients cut them at 4096 characters.
    (section) => `- ${section.id}: ${section.title}`,
  );
  return (
    "## Task guides\n" +
    `Before one of these tasks, read its guide with ${GET_GUIDANCE_TOOL_NAME} ` +
    "(the id is the topic): it names the tools and the mistakes to avoid.\n" +
    lines.join("\n")
  );
}

/** The instructions block for the compact toolset. */
export const COMPACT_TOOLSET_INSTRUCTION =
  "## Calling tools\n" +
  "This connection uses the compact toolset: only a few core tools are listed " +
  "directly. Every other tool is found with ai_findTools, which returns each " +
  `match with its inputSchema, and is called through ${CALL_TOOL_NAME} (reads) ` +
  `or ${CALL_WRITE_TOOL_NAME} (changes) with its exact name and arguments.`;
