import type { ResultEnvelope } from "@checkstack/common";

/** What the playground holds after a render. */
export type PlaygroundResult =
  | { kind: "ok"; mode: "template" | "condition"; output?: string; booleanResult?: boolean }
  | { kind: "err"; message: string; line?: number; column?: number };

/**
 * A playground render as a `ResultEnvelope`: a rendered template is a text
 * body, a condition is its boolean, a failure carries where it happened.
 */
export function playgroundEnvelope(result: PlaygroundResult): ResultEnvelope {
  if (result.kind === "err") {
    const where = result.line === undefined ? "" : ` (line ${result.line}, column ${result.column ?? 0})`;
    return { verdict: "failed", summary: `Render failed: ${result.message}${where}`, sections: [] };
  }
  if (result.mode === "condition") {
    const value = result.booleanResult === true;
    return {
      verdict: "passed",
      summary: `The condition is ${value ? "true" : "false"}`,
      sections: [{ kind: "value", id: "result", label: "Result", value }],
    };
  }
  const output = result.output ?? "";
  return {
    verdict: "passed",
    summary: `Rendered ${output.length} ${output.length === 1 ? "character" : "characters"}`,
    sections: [
      {
        kind: "body",
        id: "output",
        label: "Output",
        contentType: "text/plain",
        text: output,
        byteLength: new TextEncoder().encode(output).byteLength,
      },
    ],
  };
}
