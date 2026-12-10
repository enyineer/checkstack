import {
  StepTestContextSchema,
  type ExampleScopeResult,
  type StepTestContext,
  type StepTestResult,
} from "@checkstack/automation-common";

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
