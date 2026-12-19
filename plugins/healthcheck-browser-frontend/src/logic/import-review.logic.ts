import {
  generateStepId,
  importChromeRecording,
  type BrowserStep,
  type NeedsSecret,
  type RecorderImportResult,
  type SuggestedAssertion,
} from "@checkstack/healthcheck-browser-common";

/**
 * Pure rules of the recording import review: parse what the user pasted or
 * dropped, bind every password-like field to a secret, choose the suggested
 * final-page checks, and merge the result into the existing steps.
 */

/** Largest recording the editor reads (a long recording is well under this). */
export const MAX_RECORDING_BYTES = 2 * 1024 * 1024;

export type ReadRecording =
  | { ok: true; result: Extract<RecorderImportResult, { ok: true }> }
  | { ok: false; error: string };

/** Parse the text of a recording; refuses an oversized input before parsing it. */
export function readRecording({ text }: { text: string }): ReadRecording {
  if (text.trim().length === 0) return { ok: false, error: "The recording is empty." };
  if (text.length > MAX_RECORDING_BYTES) {
    return { ok: false, error: "This file is larger than 2 MB, which is far more than a recording needs." };
  }
  const result = importChromeRecording({ input: text });
  if (!result.ok) return { ok: false, error: result.error };
  if (result.steps.length === 0) {
    return { ok: false, error: "No steps could be imported from this recording." };
  }
  return { ok: true, result };
}

/** Binding of one secret-needing step: the env name steps read and the secret behind it. */
export interface SecretBinding {
  envName: string;
  /** Name of the stored secret (`${{ secrets.<name> }}`). Empty until chosen. */
  secretName: string;
}

const ENV_NAME_REGEX = /^[A-Za-z_]\w{0,63}$/;

export function isValidEnvName({ name }: { name: string }): boolean {
  return ENV_NAME_REGEX.test(name);
}

/** A readable default env name for a step needing a secret: `PASSWORD`, `API_TOKEN`... */
export function suggestEnvName({
  need,
  taken,
}: {
  need: NeedsSecret;
  taken: ReadonlySet<string>;
}): string {
  const base = need.reason === "token-like-value" ? "API_TOKEN" : "PASSWORD";
  let name = base;
  let counter = 2;
  while (taken.has(name)) {
    name = `${base}_${counter}`;
    counter += 1;
  }
  return name;
}

/** Default bindings for each `needsSecret` entry, with distinct env names. */
export function defaultBindings({
  needs,
  existingEnv,
}: {
  needs: readonly NeedsSecret[];
  existingEnv: Readonly<Record<string, string>>;
}): Record<string, SecretBinding> {
  const taken = new Set(Object.keys(existingEnv));
  const bindings: Record<string, SecretBinding> = {};
  for (const need of needs) {
    const envName = suggestEnvName({ need, taken });
    taken.add(envName);
    bindings[need.stepId] = { envName, secretName: "" };
  }
  return bindings;
}

/** Whether every secret-needing step is bound to a valid env name and a secret name. */
export function allBound({
  needs,
  bindings,
}: {
  needs: readonly NeedsSecret[];
  bindings: Readonly<Record<string, SecretBinding>>;
}): boolean {
  return needs.every((need) => {
    const binding = bindings[need.stepId];
    return (
      binding !== undefined &&
      isValidEnvName({ name: binding.envName }) &&
      binding.secretName.trim().length > 0
    );
  });
}

/** Problems with the bindings, for inline messages (empty when all fine). */
export function bindingProblems({
  needs,
  bindings,
}: {
  needs: readonly NeedsSecret[];
  bindings: Readonly<Record<string, SecretBinding>>;
}): Record<string, string> {
  const problems: Record<string, string> = {};
  for (const need of needs) {
    const binding = bindings[need.stepId];
    if (!binding || binding.secretName.trim().length === 0) {
      problems[need.stepId] = "Choose the secret that holds this value.";
    } else if (!isValidEnvName({ name: binding.envName })) {
      problems[need.stepId] = "Use letters, digits and underscores, starting with a letter.";
    }
  }
  return problems;
}

/** The `${{ secrets.NAME }}` template stored in `secretEnv`. */
export function secretReference({ secretName }: { secretName: string }): string {
  return `\${{ secrets.${secretName.trim()} }}`;
}

/** The `${{ env.NAME }}` reference a step reads. */
export function envReference({ envName }: { envName: string }): string {
  return `\${{ env.${envName} }}`;
}

/**
 * Apply bindings: each secret-needing fill gets `${{ env.NAME }}`, and the
 * `secretEnv` mapping gains `NAME -> ${{ secrets.x }}` (existing entries stay).
 */
export function applyBindings({
  steps,
  bindings,
  secretEnv,
}: {
  steps: readonly BrowserStep[];
  bindings: Readonly<Record<string, SecretBinding>>;
  secretEnv: Readonly<Record<string, string>>;
}): { steps: BrowserStep[]; secretEnv: Record<string, string> } {
  const nextEnv: Record<string, string> = { ...secretEnv };
  const nextSteps = steps.map((step): BrowserStep => {
    const binding = bindings[step.id];
    if (!binding || step.type !== "fill") return step;
    nextEnv[binding.envName] = secretReference({ secretName: binding.secretName });
    return { ...step, value: envReference({ envName: binding.envName }), sensitive: true };
  });
  return { steps: nextSteps, secretEnv: nextEnv };
}

/** Steps with the chosen suggested checks appended. */
export function withSuggestedChecks({
  steps,
  suggestions,
  chosen,
}: {
  steps: readonly BrowserStep[];
  suggestions: readonly SuggestedAssertion[];
  chosen: ReadonlySet<string>;
}): BrowserStep[] {
  return [
    ...steps,
    ...suggestions.filter((suggestion) => chosen.has(suggestion.id)).map((suggestion) => suggestion.step),
  ];
}

/**
 * Give imported steps ids that do not clash with the existing ones. Returns the
 * steps and the id each imported id became (bindings follow it).
 */
export function reidAgainst({
  existing,
  incoming,
}: {
  existing: readonly BrowserStep[];
  incoming: readonly BrowserStep[];
}): { steps: BrowserStep[]; idMap: Map<string, string> } {
  const taken = new Set(existing.map((step) => step.id));
  const idMap = new Map<string, string>();
  const steps = incoming.map((step) => {
    if (!taken.has(step.id)) {
      taken.add(step.id);
      idMap.set(step.id, step.id);
      return step;
    }
    const id = generateStepId({ base: step.id, taken });
    idMap.set(step.id, id);
    return { ...step, id };
  });
  return { steps, idMap };
}

/** How many Recorder events became how many steps ("Imported 12 steps from 41 recorded events"). */
export function importSummary({
  result,
}: {
  result: Extract<RecorderImportResult, { ok: true }>;
}): string {
  const steps = result.steps.length;
  const events = result.stats.recorderSteps;
  const noun = steps === 1 ? "step" : "steps";
  return `${steps} ${noun} from ${events} recorded ${events === 1 ? "event" : "events"}`;
}

const SECRET_NAME_IN_REFERENCE = /^\$\{\{\s*secrets\.([\w.-]+)\s*\}\}$/;

/** The stored secret name in a `${{ secrets.NAME }}` mapping value, or undefined. */
export function parseSecretReference({ text }: { text: string }): string | undefined {
  return SECRET_NAME_IN_REFERENCE.exec(text.trim())?.[1];
}

const SINGLE_ENV_REFERENCE = /^\$\{\{\s*env\.([A-Za-z_]\w{0,63})\s*\}\}$/;

/** The binding a sensitive fill currently has (empty parts when it is unbound). */
export function bindingOfFill({
  value,
  secretEnv,
}: {
  value: string;
  secretEnv: Readonly<Record<string, string>>;
}): SecretBinding {
  const envName = SINGLE_ENV_REFERENCE.exec(value.trim())?.[1] ?? "";
  const secretName = envName ? (parseSecretReference({ text: secretEnv[envName] ?? "" }) ?? "") : "";
  return { envName, secretName };
}

/**
 * Change the binding of a step: the step reads the new env name and the
 * mapping follows. The previous env name is dropped from the mapping when no
 * other step still reads it.
 */
export function rebind({
  steps,
  stepId,
  binding,
  secretEnv,
}: {
  steps: readonly BrowserStep[];
  stepId: string;
  binding: SecretBinding;
  secretEnv: Readonly<Record<string, string>>;
}): { steps: BrowserStep[]; secretEnv: Record<string, string> } {
  const current = steps.find((step) => step.id === stepId);
  const previousEnv =
    current?.type === "fill" ? bindingOfFill({ value: current.value, secretEnv }).envName : "";
  const nextSteps = steps.map((step): BrowserStep =>
    step.id === stepId && step.type === "fill"
      ? { ...step, value: envReference({ envName: binding.envName }), sensitive: true }
      : step,
  );
  const nextEnv: Record<string, string> = { ...secretEnv };
  if (previousEnv && previousEnv !== binding.envName) {
    const stillUsed = nextSteps.some(
      (step) => step.id !== stepId && JSON.stringify(step).includes(`env.${previousEnv}`),
    );
    if (!stillUsed) delete nextEnv[previousEnv];
  }
  if (isValidEnvName({ name: binding.envName })) {
    nextEnv[binding.envName] = secretReference({ secretName: binding.secretName });
  }
  return { steps: nextSteps, secretEnv: nextEnv };
}
