import type { z } from "zod";
import { coerceDateValues, collectDateOffsetIssues } from "./chat/model-schema";
import type { ToolValidationIssue } from "./propose-apply/validation-error";

export type ToolInputValidation =
  | { success: true; data: unknown }
  | { success: false; issues: ToolValidationIssue[] };

/**
 * Validate raw tool arguments against the tool's zod input schema, applying the
 * same model-boundary date handling the chat path uses: ISO date strings that
 * carry an explicit offset are coerced to `Date`, anything else at a date
 * position is reported. Used for every transport whose arguments arrive as raw
 * JSON (MCP, replayed proposal payloads) and by the generic dry-run of
 * contract-projected tools.
 *
 * Failures come back as {@link ToolValidationIssue}s the model can act on.
 */
export function validateToolInput({
  schema,
  input,
}: {
  schema: z.ZodType;
  input: unknown;
}): ToolInputValidation {
  const dateIssues = collectDateOffsetIssues(input, schema);
  if (dateIssues.length > 0) {
    return {
      success: false,
      issues: dateIssues.map((message) => ({ path: [], message })),
    };
  }
  const parsed = schema.safeParse(coerceDateValues(input, schema));
  if (parsed.success) return { success: true, data: parsed.data };
  return {
    success: false,
    issues: parsed.error.issues.map((issue) => ({
      path: issue.path.map((segment) =>
        typeof segment === "number" ? segment : String(segment),
      ),
      message: issue.message,
    })),
  };
}
