import type { ResultEnvelope, ResultSection } from "@checkstack/common";
import {
  StepTestContextSchema,
  type ExampleScopeResult,
  type StepTestContext,
  type StepTestResult,
} from "@checkstack/automation-common";

/**
 * Whether an action has its own script test (so the generic "Test this step"
 * panel is skipped). Keyed on `x-script-testable`, the field that renders the
 * script test, NOT on `x-editor-types`: a webhook body is a multi-type editor
 * too, and keying on that hid "Test this step" from every action with a
 * JSON/YAML body.
 */
export function hasOwnScriptTest(schema: Record<string, unknown>): boolean {
  const properties = schema["properties"];
  if (properties === null || typeof properties !== "object") return false;
  return Object.values(properties).some(
    (property: unknown) =>
      property !== null &&
      typeof property === "object" &&
      Reflect.get(property, "x-script-testable") === true,
  );
}

/** The editable fake context a step test starts with. */
export function initialStepTestContextText({
  exampleScope,
  event,
}: {
  exampleScope: ExampleScopeResult | undefined;
  event: string;
}): string {
  const context: StepTestContext = {
    trigger: {
      event: exampleScope?.trigger.event || event,
      payload: exampleScope?.trigger.payload ?? {},
    },
    artifacts: exampleScope?.artifacts ?? {},
    var: {},
  };
  return JSON.stringify(context, null, 2);
}

export type ParsedStepContext =
  | { ok: true; context: StepTestContext }
  | { ok: false; error: string };

/** Parse and validate the context textarea. */
export function parseStepTestContext({
  text,
}: {
  text: string;
}): ParsedStepContext {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "The context is not valid JSON." };
  }
  const parsed = StepTestContextSchema.safeParse(raw);
  return parsed.success
    ? { ok: true, context: parsed.data }
    : {
        ok: false,
        error: `The context needs trigger.payload, artifacts and var objects (${parsed.error.issues[0]?.message ?? "invalid"}).`,
      };
}

export type StepTestOutcome = {
  tone: "ok" | "error" | "info";
  title: string;
  detail?: string;
};

/** One headline for a step test result. */
export function describeStepTestResult({
  result,
}: {
  result: StepTestResult;
}): StepTestOutcome {
  if (result.needsConfirmation) {
    return {
      tone: "info",
      title: "Not run: this step has real side effects",
      detail: result.message,
    };
  }
  if (result.artifactError) {
    // The action really ran (side effects happened), but a real run would
    // fail the step: its output does not match its artifact type.
    return {
      tone: "error",
      title: "The step ran, but a real run would fail: its output does not match its artifact type",
      detail: result.artifactError,
    };
  }
  if (result.error) {
    return { tone: "error", title: "The step failed", detail: result.error };
  }
  if (result.mode === "preview") {
    return {
      tone: "ok",
      title: "These are the exact inputs the step would receive",
      detail: "Nothing was run.",
    };
  }
  if (result.mode === "dryRun") {
    return {
      tone: "ok",
      title: "Dry run succeeded",
      detail: "Nothing was changed or sent.",
    };
  }
  return { tone: "ok", title: "The step ran for real and succeeded" };
}

/**
 * A step test as a `ResultEnvelope` for the shared `ResultViewer`: the
 * outcome as verdict and summary, then what would be sent (dry run), the
 * exact inputs and the output as sections.
 */
export function stepTestEnvelope({ result }: { result: StepTestResult }): ResultEnvelope {
  const outcome = describeStepTestResult({ result });
  const sections: ResultSection[] = [];
  if (result.dryRun?.payload !== undefined) {
    sections.push({ kind: "value", id: "dryRun", label: "Would send", value: result.dryRun.payload });
  }
  if (result.renderedConfig) {
    sections.push({ kind: "value", id: "inputs", label: "Inputs", value: result.renderedConfig });
  }
  if (result.artifact !== undefined) {
    sections.push({
      kind: "value",
      id: "output",
      label: result.artifactError ? "Output (rejected, not recorded)" : "Output",
      value: result.artifact,
    });
  }
  const detail = result.dryRun?.summary ?? outcome.detail;
  return {
    verdict: outcome.tone === "error" ? "failed" : "passed",
    summary: detail ? `${outcome.title}. ${detail}` : outcome.title,
    sections,
  };
}
