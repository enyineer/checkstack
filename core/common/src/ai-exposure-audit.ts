import { isAiExposureRequired } from "./ai-exposure";
import { auditPreviewSpec } from "./ai-preview";
import type { ProcedureMetadata } from "./types";

const EFFECTS = new Set(["read", "mutate", "destructive"]);
const TRANSPORTS = new Set(["chat", "mcp", "automation"]);

export interface AiExposureGap {
  procedure: string;
  message: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Validate one procedure's `ai` exposure against its metadata. Pure: returns the
 * list of problems (empty when compliant or when the procedure needs no `ai`).
 */
export function auditProcedureAiExposure({
  meta,
}: {
  meta: Pick<ProcedureMetadata, "userType" | "ai"> &
    Partial<Pick<ProcedureMetadata, "operationType">>;
}): string[] {
  if (!isAiExposureRequired({ userType: meta.userType })) return [];
  const ai: unknown = meta.ai;
  // Presence is enforced by the type (`ai` is required on every user, public
  // and authenticated procedure); only the content of a declared `ai` is audited.
  if (ai === undefined) return [];
  if (!isRecord(ai)) return ["`ai` must be an object"];

  if ("exclude" in ai) {
    return isNonEmptyString(ai.exclude)
      ? []
      : ["`ai.exclude` must be a non-empty, specific reason"];
  }
  if ("handTool" in ai) {
    const ref = ai.handTool;
    return isRecord(ref) && isNonEmptyString(ref.name)
      ? []
      : ["`ai.handTool` must be a ref made with defineAiToolRef"];
  }

  const problems: string[] = [];
  if (typeof ai.effect !== "string" || !EFFECTS.has(ai.effect)) {
    problems.push(
      `\`ai.effect\` must be "read" | "mutate" | "destructive" (got ${JSON.stringify(ai.effect)})`,
    );
  }
  if (!isNonEmptyString(ai.description)) {
    problems.push("`ai.description` must be a non-empty string");
  }
  if (!isNonEmptyString(ai.label) && !isRecord(ai.label)) {
    problems.push(
      "`ai.label` must be a non-empty human name (never derived from the tool id)",
    );
  }
  if (ai.name !== undefined && !isNonEmptyString(ai.name)) {
    problems.push("`ai.name` must be a non-empty string when set");
  }
  if (ai.transports !== undefined) {
    const valid =
      Array.isArray(ai.transports) &&
      ai.transports.length > 0 &&
      ai.transports.every((t) => typeof t === "string" && TRANSPORTS.has(t));
    if (!valid) {
      problems.push(
        '`ai.transports` must be a non-empty array of "chat" | "mcp" | "automation"',
      );
    }
  }
  if (ai.projectResult !== undefined && typeof ai.projectResult !== "function") {
    problems.push("`ai.projectResult` must be a function when set");
  }
  if (ai.preview !== undefined) {
    if (ai.effect === "read") {
      problems.push("`ai.preview` is only for mutate / destructive tools");
    } else if (isRecord(ai.preview)) {
      problems.push(
        ...auditPreviewSpec({
          preview: ai.preview as unknown as Parameters<
            typeof auditPreviewSpec
          >[0]["preview"],
        }),
      );
    } else {
      problems.push("`ai.preview` must be an object");
    }
  }
  if (
    typeof ai.effect === "string" &&
    EFFECTS.has(ai.effect) &&
    ai.effect !== "read" &&
    meta.operationType === "query"
  ) {
    problems.push("a query procedure cannot have a mutate/destructive effect");
  }
  return problems;
}

/**
 * Audit a map of `procedureKey -> metadata` for one contract. Returns one gap
 * per offending procedure (messages joined).
 */
export function auditContractAiExposure({
  procedures,
}: {
  procedures: ReadonlyMap<
    string,
    Pick<ProcedureMetadata, "userType" | "ai" | "operationType">
  >;
}): AiExposureGap[] {
  const gaps: AiExposureGap[] = [];
  for (const [procedure, meta] of procedures) {
    const problems = auditProcedureAiExposure({ meta });
    if (problems.length > 0) {
      gaps.push({ procedure, message: problems.join("; ") });
    }
  }
  return gaps;
}
