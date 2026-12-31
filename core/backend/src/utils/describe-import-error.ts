import { extractErrorMessage } from "@checkstack/common";
import { z } from "zod";

/**
 * Bun's `BuildMessage` / `ResolveMessage`: what `import()` rejects with for a
 * syntax error or a missing module. They are not `Error`s, and their `message`
 * alone ("Unexpected =") does not say where.
 */
const buildMessageSchema = z.object({
  message: z.string(),
  position: z
    .object({
      file: z.string(),
      line: z.number(),
      column: z.number(),
      lineText: z.string().optional(),
    })
    .nullish(),
});

const aggregateSchema = z.object({ errors: z.array(z.unknown()).min(1) });

const MAX_ERRORS = 10;

/**
 * A failed `import()` as `file:line:column: message` with the source line under
 * it, one entry per error. An error thrown by the module itself keeps its
 * stack, which carries the location.
 */
export function describeImportError({ error }: { error: unknown }): string {
  const aggregate = aggregateSchema.safeParse(error);
  if (aggregate.success) {
    const { errors } = aggregate.data;
    const shown = errors
      .slice(0, MAX_ERRORS)
      .map((entry) => describeImportError({ error: entry }));
    if (errors.length > MAX_ERRORS) {
      shown.push(`... and ${errors.length - MAX_ERRORS} more`);
    }
    return shown.join("\n");
  }
  const parsed = buildMessageSchema.safeParse(error);
  if (parsed.success && parsed.data.position) {
    const { message, position } = parsed.data;
    const text = position.lineText?.trimEnd();
    return [
      `  ${position.file}:${position.line}:${position.column}: ${message}`,
      ...(text
        ? [`    ${text}`, `    ${" ".repeat(Math.max(0, position.column - 1))}^`]
        : []),
    ].join("\n");
  }
  const { stack } = (error ?? {}) as { stack?: unknown };
  return `  ${typeof stack === "string" ? stack : extractErrorMessage(error)}`;
}
