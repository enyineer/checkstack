import { isBrandedInstance } from "@checkstack/common";
/**
 * The error a proposable tool's `dryRun` throws when the MODEL's drafted input
 * fails semantic validation (e.g. a fabricated `runAs`, an unknown
 * `connectionId`, an unwired artifact reference).
 *
 * This is FEEDBACK the model can act on, not an exceptional fault. The chat
 * agent loop catches it and returns the structured `issues` to the model as the
 * tool result so it can self-correct and re-propose. It lives in the contract
 * package so every proposable tool, in any plugin, throws the SAME type and the
 * loop's catch is plugin-agnostic.
 */
export interface ToolValidationIssue {
  /** Dot-joinable location of the problem, e.g. `["actions", 0, "config"]`. */
  path: Array<string | number>;
  /** Human/model-facing description of what is wrong and how to fix it. */
  message: string;
}

const TOOL_VALIDATION_ERROR_BRAND = Symbol.for("checkstack.ai-backend-api.ToolValidationError");

export class ToolValidationError extends Error {
  /** Recognized by `instanceof` across copies of this package. */
  readonly [TOOL_VALIDATION_ERROR_BRAND] = true as const;

  static [Symbol.hasInstance](value: unknown): boolean {
    return isBrandedInstance({
      self: this,
      base: ToolValidationError,
      brand: TOOL_VALIDATION_ERROR_BRAND,
      value,
    });
  }

  readonly issues: ToolValidationIssue[];

  constructor({
    message,
    issues,
  }: {
    message: string;
    issues: ToolValidationIssue[];
  }) {
    super(message);
    this.name = "ToolValidationError";
    this.issues = issues;
  }
}
