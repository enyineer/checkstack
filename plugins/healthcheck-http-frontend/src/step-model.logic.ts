/**
 * Pure editing of an HTTP flow's steps: readable ids, summaries, renames that
 * keep `${{ steps.<id>.<variable> }}` references working, and the variables a
 * step exposes. No React here; see `step-model.logic.test.ts`.
 */
import { requiredMessage } from "@checkstack/common";
import {
  STEP_ID_PATTERN,
  isSensitiveByDefault,
  replaceReferences,
  type FlowExtract,
  type RequestStep,
} from "@checkstack/healthcheck-http-common";
import type { StepVariableGroup } from "@checkstack/ui";

/** Longest step id (the `STEP_ID_PATTERN` bound). */
const MAX_STEP_ID_LENGTH = 32;

/** Fallback id for a name that has no letters or digits. */
const FALLBACK_STEP_ID = "step";

/**
 * A readable id from a step name: lower case, runs of anything but `a-z`,
 * `0-9` collapse to one underscore, trimmed, at most 32 characters.
 * "Log in" becomes `log_in`; a name with no letters or digits becomes `step`.
 */
export function slugifyStepId({ name }: { name: string }): string {
  const words = name
    .normalize("NFKD")
    .replaceAll(/[\u0300-\u036F]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]/)
    .filter((word) => word !== "");
  // Cut at the length limit, then drop an underscore the cut left at the end.
  let slug = words.join("_").slice(0, MAX_STEP_ID_LENGTH);
  while (slug.endsWith("_")) slug = slug.slice(0, -1);
  return slug === "" ? FALLBACK_STEP_ID : slug;
}

/** `base`, or `base_2`, `base_3`, ... the first that is not in `taken` (always a valid id). */
export function uniqueStepId({
  base,
  taken,
}: {
  base: string;
  taken: ReadonlySet<string>;
}): string {
  const start = base === "" ? FALLBACK_STEP_ID : base.slice(0, MAX_STEP_ID_LENGTH);
  if (!taken.has(start)) return start;
  for (let n = 2; ; n += 1) {
    const suffix = `_${n}`;
    const candidate = `${start.slice(0, MAX_STEP_ID_LENGTH - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** The ids of every step except the one at `exceptIndex`. */
function otherIds({
  steps,
  exceptIndex,
}: {
  steps: readonly RequestStep[];
  exceptIndex?: number;
}): Set<string> {
  return new Set(
    steps.flatMap((step, index) => (index === exceptIndex ? [] : [step.id])),
  );
}

/** A fresh, empty request step with a readable unique id. */
export function newRequestStep({
  steps,
  name = "New request",
  seed = {},
}: {
  steps: readonly RequestStep[];
  name?: string;
  seed?: Partial<Omit<RequestStep, "type">>;
}): RequestStep {
  const id = uniqueStepId({
    base: slugifyStepId({ name }),
    taken: otherIds({ steps }),
  });
  return { type: "request", method: "GET", url: "", name, id, ...seed };
}

/** An imported step (a pasted cURL) with an id that is unique among `steps`. */
export function withUniqueId({
  step,
  steps,
}: {
  step: RequestStep;
  steps: readonly RequestStep[];
}): RequestStep {
  return {
    ...step,
    id: uniqueStepId({ base: step.id, taken: otherIds({ steps }) }),
  };
}

const TEMPLATE_PREFIX = /^(?:\$?\{\{[^}]*\}\}|\$\{[^}]*\})/;

/**
 * What a step does in a few words: `GET /api/me`. The scheme and host are
 * dropped (a flow talks to one place); a leading template such as
 * `{{ environment.baseUrl }}` is dropped too. An empty URL reads "No URL yet".
 */
export function summarizeRequest({ step }: { step: RequestStep }): string {
  const method = step.method ?? "GET";
  let rest = step.url.trim();
  if (rest === "") return `${method} (no URL yet)`;
  rest = rest.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, "");
  const template = TEMPLATE_PREFIX.exec(rest);
  if (template && rest.length > template[0].length) {
    rest = rest.slice(template[0].length);
  }
  if (rest === "" || rest.startsWith("?")) rest = `/${rest}`;
  return `${method} ${rest}`;
}

/** Rewrite `${{ steps.<from>.<variable> }}` into `${{ steps.<to>.<variable> }}`. */
function renameReferencesIn({
  text,
  from,
  to,
}: {
  text: string;
  from: string;
  to: string;
}): string {
  return replaceReferences({
    text,
    resolve: (reference) =>
      reference.kind === "step" && reference.stepId === from
        ? `\${{ steps.${to}.${reference.variable} }}`
        : undefined,
  });
}

/** The step with every reference to step `from` pointing at `to`. */
function renameReferencesInStep({
  step,
  from,
  to,
}: {
  step: RequestStep;
  from: string;
  to: string;
}): RequestStep {
  return {
    ...step,
    url: renameReferencesIn({ text: step.url, from, to }),
    ...(step.headers
      ? {
          headers: step.headers.map((header) => ({
            ...header,
            value: renameReferencesIn({ text: header.value, from, to }),
          })),
        }
      : {}),
    ...(step.body === undefined
      ? {}
      : { body: renameReferencesIn({ text: step.body, from, to }) }),
  };
}

/**
 * Give a step a new id and point the references of the steps after it at it.
 * The caller checks the id first (`validateStepIdInput`).
 */
export function renameStepId({
  steps,
  index,
  id,
}: {
  steps: readonly RequestStep[];
  index: number;
  id: string;
}): RequestStep[] {
  const current = steps[index];
  if (!current || current.id === id) return [...steps];
  return steps.map((step, position) => {
    if (position === index) return { ...step, id };
    if (position < index) return step;
    return renameReferencesInStep({ step, from: current.id, to: id });
  });
}

/**
 * Whether a step's id still follows its name: it is the slug of the name,
 * or the slug with a uniqueness suffix. A hand-edited id stops following.
 */
export function idFollowsName({ step }: { step: RequestStep }): boolean {
  const slug = slugifyStepId({ name: step.name });
  return step.id === slug || new RegExp(String.raw`^${slug}_\d+$`).test(step.id);
}

/**
 * Rename a step. While its id follows the name, the id follows too (and the
 * references to it); an id the user set by hand stays.
 */
export function renameStep({
  steps,
  index,
  name,
}: {
  steps: readonly RequestStep[];
  index: number;
  name: string;
}): RequestStep[] {
  const current = steps[index];
  if (!current) return [...steps];
  const follows = idFollowsName({ step: current });
  const renamed = steps.map((step, position) =>
    position === index ? { ...step, name } : step,
  );
  if (!follows) return renamed;
  const id = uniqueStepId({
    base: slugifyStepId({ name }),
    taken: otherIds({ steps, exceptIndex: index }),
  });
  return renameStepId({ steps: renamed, index, id });
}

/**
 * Why `id` is not usable for the step at `index`, or `undefined` when it is.
 * Mirrors the stored rules: `a-z`, `0-9`, `_`, 1 to 32 characters, unique.
 */
export function validateStepIdInput({
  steps,
  index,
  id,
}: {
  steps: readonly RequestStep[];
  index: number;
  id: string;
}): string | undefined {
  if (id === "") return requiredMessage({ field: "id" });
  if (!STEP_ID_PATTERN.test(id)) {
    return "Use 1 to 32 characters: a-z, 0-9 and underscore.";
  }
  if (otherIds({ steps, exceptIndex: index }).has(id)) {
    return `Another step already uses "${id}".`;
  }
  return undefined;
}

/** A copy of a step to insert after it: a fresh name and id, nothing shared. */
export function duplicateStep({
  steps,
  index,
}: {
  steps: readonly RequestStep[];
  index: number;
}): RequestStep {
  const original = steps[index] as RequestStep;
  const name = `${original.name} copy`.slice(0, 100);
  return {
    ...structuredClone(original),
    name,
    id: uniqueStepId({
      base: slugifyStepId({ name }),
      taken: otherIds({ steps }),
    }),
  };
}

/** Whether an extracted value is masked: the user's choice, else the backend's default. */
export function isExtractSensitive({ extract }: { extract: FlowExtract }): boolean {
  return (
    extract.sensitive ??
    isSensitiveByDefault({ from: extract.from, variable: extract.variable })
  );
}

/**
 * Set the mask choice of an extract. A choice equal to the default is not
 * stored, so the config stays free of values the backend would pick anyway.
 */
export function setExtractSensitive({
  extract,
  sensitive,
}: {
  extract: FlowExtract;
  sensitive: boolean;
}): FlowExtract {
  const fallback = isSensitiveByDefault({
    from: extract.from,
    variable: extract.variable,
  });
  const { sensitive: _drop, ...rest } = extract;
  return sensitive === fallback ? rest : { ...rest, sensitive };
}

/** The variables each step exposes to the steps after it. */
export function stepVariableGroups({
  steps,
}: {
  steps: readonly RequestStep[];
}): StepVariableGroup[] {
  return steps.map((step) => ({
    stepId: step.id,
    title: step.name,
    variables: (step.extract ?? [])
      .filter((extract) => extract.variable !== "")
      .map((extract) => ({
        name: extract.variable,
        type: "string",
        description: `${extractSourceLabel({ from: extract.from })}: ${extract.expression}`,
        sensitive: isExtractSensitive({ extract }),
      })),
  }));
}

/** The groups a step may reference: those of the steps before it. */
export function variableGroupsBefore({
  steps,
  index,
}: {
  steps: readonly RequestStep[];
  index: number;
}): StepVariableGroup[] {
  return stepVariableGroups({ steps: steps.slice(0, index) });
}

const EXTRACT_SOURCE_LABELS: Record<FlowExtract["from"], string> = {
  jsonPath: "JSON body",
  header: "Response header",
  regex: "Body text (regex)",
  cookie: "Cookie",
};

export function extractSourceLabel({ from }: { from: FlowExtract["from"] }): string {
  return EXTRACT_SOURCE_LABELS[from];
}

/** What the expression of an extract looks like, per source. */
export const EXTRACT_PLACEHOLDERS: Record<FlowExtract["from"], string> = {
  jsonPath: "$.token",
  header: "x-csrf-token",
  regex: 'name="csrf" value="([^"]+)"',
  cookie: "session",
};

/** A new extract row. */
export function newExtract({
  existing,
}: {
  existing: readonly FlowExtract[];
}): FlowExtract {
  const taken = new Set(existing.map((extract) => extract.variable));
  let variable = "value";
  for (let n = 2; taken.has(variable); n += 1) variable = `value_${n}`;
  return { from: "jsonPath", expression: "", variable };
}

/** The reference a later step writes to read a variable of this step. */
export function variableReference({
  stepId,
  variable,
}: {
  stepId: string;
  variable: string;
}): string {
  return `\${{ steps.${stepId}.${variable} }}`;
}
