import { z } from "zod";
import { FlowGraphSchema, FlowLanguageSchema } from "./call-flow";
import { FlowNodeTypeInfoSchema } from "./flow-node-type";
import { FLOW_ISSUE_CODES } from "./validate-flow";

/** One problem of a flow, pinned to the node (and output) it belongs to. */
export const FlowIssueSchema = z.object({
  severity: z.enum(["error", "warning"]),
  code: z.enum(FLOW_ISSUE_CODES),
  message: z.string().max(2000),
  nodeId: z.string().max(64).optional(),
  port: z.string().max(80).optional(),
});

export const FlowValidationSchema = z.object({
  errors: z.array(FlowIssueSchema).max(500),
  warnings: z.array(FlowIssueSchema).max(500),
  /** True when there is no error (warnings are allowed). */
  valid: z.boolean(),
});

export const ListFlowNodeTypesOutputSchema = z.object({
  nodeTypes: z.array(FlowNodeTypeInfoSchema).max(500),
});

export const ValidateFlowInputSchema = z.object({
  graph: FlowGraphSchema.describe("The (draft) flow graph to check."),
  language: FlowLanguageSchema.optional().describe(
    "The language of the flow (default en): every text must exist in it.",
  ),
});

/** What happens on one output of a node, in words. */
export const ScriptOutputSchema = z.object({
  /** The port name ("1", "no-answer", "intent:yes"). */
  port: z.string().max(80),
  /** "Press 1", "No answer", "Says: Yes". */
  label: z.string().max(300),
  /** The node it leads to, or "hangs up" / "(not connected)". */
  goesTo: z.string().max(200),
});
export type ScriptOutput = z.infer<typeof ScriptOutputSchema>;

/** One node of the preview script. `kind` is the verb the node type gives itself, shown as is ("Says", "Asks", "Waits"). */
export const ScriptLineSchema = z.object({
  /** The node id (named `stepId` for the older preview consumers). */
  stepId: z.string().max(64),
  kind: z.string().max(40),
  text: z.string().max(2000),
  /** True when the text is the fallback of an assistant-written node. */
  fallback: z.boolean().optional(),
  /** True when the text is spoken aloud on the call (shown in quotes); false when it describes what the step does. */
  spoken: z.boolean().optional(),
  /** Where each output goes, in the order the node lists them. */
  outputs: z.array(ScriptOutputSchema).max(60).optional(),
});
export type ScriptLine = z.infer<typeof ScriptLineSchema>;

export const PreviewFlowInputSchema = z.object({
  graph: FlowGraphSchema.describe("The (draft) flow graph to preview."),
  locale: z.string().min(2).max(16).describe("The language to render."),
});

export const PreviewFlowOutputSchema = z.object({
  lines: z.array(ScriptLineSchema).max(200),
});
