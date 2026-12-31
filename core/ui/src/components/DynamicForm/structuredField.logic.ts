import type { ErrorObject } from "ajv";
import { extractErrorMessage, issueText } from "@checkstack/common";
import { parse as parseJsonc, type ParseError } from "jsonc-parser";
import { parseDocument, stringify } from "yaml";
import { describePath, errorsOfChosenBranch, problemFromAjv } from "./fieldMessages.logic";
import type { JsonSchema, JsonSchemaProperty } from "./types";

/**
 * Pure rules of the JSON/YAML text editor DynamicForm shows for a plugin
 * field kind (`x-field-kind`) whose editor is not loaded. The text is the
 * escape hatch: the same value a step editor edits, written by hand.
 */

export type StructuredFormat = "json" | "yaml";

export type StructuredParse =
  | { ok: true; value: unknown }
  | { ok: false; message: string; line?: number; column?: number };

/** Serialize a value for the text editor. `undefined` reads as an empty list/object stub. */
export function formatStructured({
  value,
  format,
  empty = {},
}: {
  value: unknown;
  format: StructuredFormat;
  /** What an unset field starts as. */
  empty?: unknown;
}): string {
  const shown = value === undefined ? empty : value;
  return format === "json"
    ? JSON.stringify(shown, undefined, 2)
    : stringify(shown, { indent: 2, lineWidth: 0 }).trimEnd();
}

/** Parse the editor text. Errors carry a 1-based line and column when known. */
export function parseStructured({
  text,
  format,
}: {
  text: string;
  format: StructuredFormat;
}): StructuredParse {
  if (format === "json") {
    try {
      return { ok: true, value: JSON.parse(text) as unknown };
    } catch (error) {
      const message = extractErrorMessage(error, "Invalid JSON");
      return { ok: false, message: `Invalid JSON: ${message}`, ...jsonPosition({ text }) };
    }
  }
  const document = parseDocument(text);
  const first = document.errors[0];
  if (first) {
    const position = first.linePos?.[0];
    return {
      ok: false,
      message: `Invalid YAML: ${(first.message.split("\n")[0] ?? first.message).replace(/ at line \d+, column \d+:?$/, "")}`,
      ...(position ? { line: position.line, column: position.col } : {}),
    };
  }
  return { ok: true, value: document.toJS() as unknown };
}

/**
 * Line and column of the first JSON syntax error. The runtime's own
 * `JSON.parse` message does not always carry a position (Bun's does not), so
 * the position comes from a tolerant parse of the same text.
 */
function jsonPosition({ text }: { text: string }): { line?: number; column?: number } {
  const errors: ParseError[] = [];
  parseJsonc(text, errors, { allowTrailingComma: false, disallowComments: true });
  const first = errors[0];
  if (!first) return {};
  const before = text.slice(0, first.offset);
  return {
    line: before.split("\n").length,
    column: first.offset - (before.lastIndexOf("\n") + 1) + 1,
  };
}

/** An Ajv error as the fallback editor lists it. */
export interface SchemaProblem {
  /** `[2, "url"]` for `/2/url`. */
  path: Array<string | number>;
  message: string;
}

/**
 * Turn the validator's errors into problems in people's words, in the order of
 * the text, one per place.
 */
export function schemaProblems({
  errors,
  propSchema,
  label,
}: {
  errors: readonly ErrorObject[] | null | undefined;
  propSchema: JsonSchemaProperty;
  /** The field's label, which names the entries of a list ("Step 2"). */
  label: string;
}): SchemaProblem[] {
  const out: SchemaProblem[] = [];
  const seen = new Set<string>();
  for (const error of errorsOfChosenBranch(errors ?? [])) {
    const problem = problemFromAjv({ schema: propSchema as JsonSchema, error, rootLabel: label });
    if (!problem || seen.has(problem.path)) continue;
    seen.add(problem.path);
    out.push({
      path: (problem.path === "" ? [] : problem.path.split(".")).map((segment) =>
        /^\d+$/.test(segment) ? Number(segment) : segment,
      ),
      message: problem.message,
    });
  }
  return out;
}

/** A problem as one line: "Step 2, URL: enter a full URL". */
export function problemLine({
  problem,
  propSchema,
  label,
}: {
  problem: { path: ReadonlyArray<string | number>; message: string };
  propSchema: JsonSchemaProperty;
  label: string;
}): string {
  return issueText({
    place: describePath({ path: problem.path, propSchema, label }),
    message: problem.message,
  });
}
