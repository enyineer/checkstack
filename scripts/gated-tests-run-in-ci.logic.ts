/**
 * Pure logic behind `scripts/gated-tests-run-in-ci.test.ts`: every gated bun
 * test (`describe.skipIf(...)`, `it.if(...)`, ...) must be gated on an env
 * lane that some CI step turns on while running that file. A gate no CI job
 * satisfies is a test that is skipped everywhere, which is how two telemetry
 * integration suites, two network e2e suites and the favicon test sat dead.
 *
 * Rules (see `checkGatedTests`):
 * - A gate may only read env vars (`process.env.X`, `Bun.env.X`, the
 *   `isIntegrationEnabled()` / `isLoadTestEnabled()` helpers, or a local
 *   `const` built from those). A host probe (`dockerAvailable`, sandbox
 *   capabilities, "does this module load", "is this an LFS pointer") is not a
 *   lane: assert it inside the suite so a missing capability fails loudly.
 * - A gate on `CHECKSTACK_IT` lives in a `*.it.test.ts` file: that is what the
 *   integration job runs (`bun test it.test`).
 * - Some CI step must set every env var of the gate and run a `bun test`
 *   whose path filters match the file.
 * - An unconditional `.skip(` / `.todo(` never runs; remove it or gate it.
 */

const GATE_MODIFIERS = ["skipIf", "if", "runIf", "skip", "todo"] as const;
export type GateModifier = (typeof GATE_MODIFIERS)[number];

function asModifier(value: string | undefined): GateModifier | undefined {
  return GATE_MODIFIERS.find((modifier) => modifier === value);
}

export interface TestGate {
  line: number;
  modifier: GateModifier;
  /** The condition passed to the gate; `null` for `.skip(` / `.todo(`. */
  condition: string | null;
}

export interface CiStep {
  /** `<workflow file> > <job id> > <step name>`, for messages. */
  label: string;
  env: Readonly<Record<string, string>>;
  /** One entry per `bun test` invocation: its path filters (empty = every file). */
  testRuns: readonly (readonly string[])[];
}

export interface GateViolation {
  file: string;
  line: number;
  message: string;
}

/** Env vars the shared test helpers read (`@checkstack/test-utils-backend`). */
export const GATE_HELPERS: Readonly<Record<string, readonly string[]>> = {
  isIntegrationEnabled: ["CHECKSTACK_IT"],
  isProtocolItEnabled: ["CHECKSTACK_IT", "CHECKSTACK_IT_PROTOCOLS"],
  isLoadTestEnabled: ["CHECKSTACK_IT", "CHECKSTACK_LOAD_TESTS"],
};

const INTEGRATION_ENV = "CHECKSTACK_IT";
const IT_FILE = /\.it\.test\.tsx?$/;
const ALLOWED_WORDS = new Set(["Boolean", "true", "false", "undefined", "null"]);

// ---------------------------------------------------------------------------
// Source scanning
// ---------------------------------------------------------------------------

/**
 * Marks which characters of `source` are code (not inside a comment or a
 * string/template literal), so a gate written inside a string or a comment is
 * never mistaken for a real one.
 */
export function codeMask({ source }: { source: string }): boolean[] {
  const mask: boolean[] = Array.from({ length: source.length }, () => true);
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") mask[i++] = false;
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      const stop = end === -1 ? source.length : end + 2;
      while (i < stop) mask[i++] = false;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      mask[i++] = false;
      while (i < source.length && source[i] !== ch) {
        if (source[i] === "\\") mask[i++] = false;
        mask[i++] = false;
      }
      mask[i++] = false;
      continue;
    }
    i += 1;
  }
  return mask;
}

const QUOTES = new Set(['"', "'", "`"]);
const OPENERS = new Set(["(", "[", "{"]);
const CLOSERS = new Set([")", "]", "}"]);

/** Index of the closing quote of the string literal opening at `at`. */
function stringEnd({ source, at }: { source: string; at: number }): number {
  const quote = source[at];
  let i = at + 1;
  while (i < source.length && source[i] !== quote) i += source[i] === "\\" ? 2 : 1;
  return i;
}

/**
 * Index of the first `stopAt` character at bracket depth `depth` (after
 * applying that character's own bracket), scanning from `from` and skipping
 * string literals; `source.length` when there is none.
 */
function scanBalanced({
  source,
  from,
  stopAt,
  depth: stopDepth,
}: {
  source: string;
  from: number;
  stopAt: string;
  depth: number;
}): number {
  let depth = 0;
  for (let i = from; i < source.length; i += 1) {
    const ch = source[i] ?? "";
    if (QUOTES.has(ch)) {
      i = stringEnd({ source, at: i });
      continue;
    }
    if (OPENERS.has(ch)) depth += 1;
    if (CLOSERS.has(ch)) depth -= 1;
    if (ch === stopAt && depth === stopDepth) return i;
  }
  return source.length;
}

/** Index of the `)` closing the `(` at `open`, skipping strings. */
function matchingParen({ source, open }: { source: string; open: number }): number {
  const close = scanBalanced({ source, from: open, stopAt: ")", depth: 0 });
  return close === source.length ? -1 : close;
}

/** Every `describe|it|test.(skipIf|if|runIf|skip|todo)(` in code. */
export function findTestGates({ source }: { source: string }): TestGate[] {
  const mask = codeMask({ source });
  const gates: TestGate[] = [];
  const pattern = /\b(?:describe|it|test)\.(skipIf|if|runIf|skip|todo)\s*\(/g;
  for (const match of source.matchAll(pattern)) {
    const start = match.index;
    if (!mask[start]) continue;
    const modifier = asModifier(match[1]);
    if (!modifier) continue;
    const line = source.slice(0, start).split("\n").length;
    if (modifier === "skip" || modifier === "todo") {
      gates.push({ line, modifier, condition: null });
      continue;
    }
    const open = start + match[0].length - 1;
    const close = matchingParen({ source, open });
    const condition = close === -1 ? "" : source.slice(open + 1, close).trim();
    gates.push({ line, modifier, condition });
  }
  return gates;
}

/** The initializer of a top-level `const|let <name> =`, up to its `;`. */
function initializerOf({ source, name }: { source: string; name: string }): string | null {
  const decl = new RegExp(String.raw`\b(?:const|let)\s+${name}\s*(?::[^=]+)?=`).exec(source);
  if (!decl) return null;
  const start = decl.index + decl[0].length;
  return source.slice(start, scanBalanced({ source, from: start, stopAt: ";", depth: 0 }));
}

export interface ResolvedGate {
  /** Env vars the gate reads (sorted, unique). */
  envVars: string[];
  /** Identifiers that are not an env lane (host probes, runtime values). */
  unknown: string[];
}

/**
 * Resolve a gate condition to the env vars it reads, inlining local `const`s
 * built from env reads. Anything else it depends on is reported as unknown.
 */
export function resolveGate({
  condition,
  source,
}: {
  condition: string;
  source: string;
}): ResolvedGate {
  const envVars = new Set<string>();
  const unknown = new Set<string>();
  const seen = new Set<string>();

  /** Collects env vars; false when the expression also reads something else. */
  const visit = (expression: string, depth: number): boolean => {
    let pure = true;
    let rest = expression;
    rest = rest.replaceAll(
      /\b(?:process\.env|Bun\.env)(?:\.([A-Za-z_]\w*)|\[\s*["'`]([A-Za-z_]\w*)["'`]\s*\])/g,
      (_all, dotted: string | undefined, indexed: string | undefined) => {
        const name = dotted ?? indexed;
        if (name) envVars.add(name);
        return " ";
      },
    );
    for (const [helper, vars] of Object.entries(GATE_HELPERS)) {
      rest = rest.replaceAll(new RegExp(String.raw`\b${helper}\s*\(\s*\)`, "g"), () => {
        for (const name of vars) envVars.add(name);
        return " ";
      });
    }
    rest = rest.replaceAll(/(["'`])(?:\\.|(?!\1).)*\1/g, " ");
    for (const [word] of rest.matchAll(/[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*/g)) {
      const root = word.split(".")[0] ?? word;
      if (ALLOWED_WORDS.has(root)) continue;
      if (seen.has(root)) continue;
      seen.add(root);
      const init = depth < 5 ? initializerOf({ source, name: root }) : null;
      const resolved = init !== null && visit(init, depth + 1);
      if (!resolved) {
        pure = false;
        // Report what the gate itself names, not the internals of a probe.
        if (depth === 0) unknown.add(root);
      }
    }
    return pure;
  };

  visit(condition, 0);
  return { envVars: [...envVars].toSorted(), unknown: [...unknown].toSorted() };
}

// ---------------------------------------------------------------------------
// Workflow scanning
// ---------------------------------------------------------------------------

const VALUE_FLAGS = new Set([
  "--timeout",
  "-t",
  "--test-name-pattern",
  "--preload",
  "--rerun-each",
  "--env-file",
  "--cwd",
]);

/** Path filters of every `bun [flags] test [args]` in a shell script. */
export function bunTestRuns({ script }: { script: string }): string[][] {
  const joined = script.replaceAll(/\\\n\s*/g, " ");
  const runs: string[][] = [];
  for (const rawLine of joined.split("\n")) {
    // Drop redirections (`2>&1`, `> out.txt`) so their fd is not a filter.
    const line = rawLine.replaceAll(/\s\d*>>?&?\S*/g, " ");
    for (const match of line.matchAll(/\bbun((?:\s+--?[\w-]+(?:=\S+)?)*)\s+test\b([^|&;>\n]*)/g)) {
      const args = (match[2] ?? "").trim().split(/\s+/).filter(Boolean);
      const filters: string[] = [];
      for (let i = 0; i < args.length; i += 1) {
        const arg = args[i] ?? "";
        if (arg.startsWith("-")) {
          if (VALUE_FLAGS.has(arg)) i += 1;
          continue;
        }
        filters.push(arg);
      }
      runs.push(filters);
    }
  }
  return runs;
}

type EnvMap = Record<string, string>;

function stringEnv(value: unknown): EnvMap {
  if (value === null || typeof value !== "object") return {};
  const out: EnvMap = {};
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean") {
      out[key] = String(raw);
    }
  }
  return out;
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

/** Every step of a parsed workflow, with its effective env and `bun test` runs. */
export function ciStepsOf({
  workflowFile,
  workflow,
}: {
  workflowFile: string;
  workflow: unknown;
}): CiStep[] {
  const root = record(workflow);
  const workflowEnv = stringEnv(root.env);
  const steps: CiStep[] = [];
  for (const [jobId, jobValue] of Object.entries(record(root.jobs))) {
    const job = record(jobValue);
    const jobEnv = { ...workflowEnv, ...stringEnv(job.env) };
    const jobSteps = Array.isArray(job.steps) ? job.steps : [];
    for (const [index, stepValue] of jobSteps.entries()) {
      const step = record(stepValue);
      const run = typeof step.run === "string" ? step.run : "";
      const name = typeof step.name === "string" ? step.name : `step ${index + 1}`;
      steps.push({
        label: `${workflowFile} > ${jobId} > ${name}`,
        env: { ...jobEnv, ...stringEnv(step.env) },
        testRuns: bunTestRuns({ script: run }),
      });
    }
  }
  return steps;
}

// ---------------------------------------------------------------------------
// The check
// ---------------------------------------------------------------------------

function isTruthyEnv(value: string | undefined): boolean {
  return value !== undefined && value !== "" && value !== "0" && value !== "false";
}

/** Does `bun test <filters>` (run from the repo root) pick up `file`? */
export function testRunCovers({
  filters,
  file,
}: {
  filters: readonly string[];
  file: string;
}): boolean {
  if (filters.length === 0) return true;
  return filters.some((filter) => file.includes(filter.replace(/^\.\//, "")));
}

/** CI steps that set every var in `envVars` and run `file`. */
export function stepsSatisfying({
  envVars,
  file,
  steps,
}: {
  envVars: readonly string[];
  file: string;
  steps: readonly CiStep[];
}): CiStep[] {
  return steps.filter(
    (step) =>
      envVars.every((name) => isTruthyEnv(step.env[name])) &&
      step.testRuns.some((filters) => testRunCovers({ filters, file })),
  );
}

export function checkGatedTests({
  files,
  steps,
}: {
  files: readonly { path: string; source: string }[];
  steps: readonly CiStep[];
}): GateViolation[] {
  const violations: GateViolation[] = [];
  for (const { path, source } of files) {
    for (const gate of findTestGates({ source })) {
      const at = { file: path, line: gate.line };
      if (gate.condition === null) {
        violations.push({
          ...at,
          message: `unconditional .${gate.modifier}(): this test never runs. Delete it, fix it, or gate it on an env lane CI turns on.`,
        });
        continue;
      }
      const { envVars, unknown } = resolveGate({ condition: gate.condition, source });
      if (unknown.length > 0) {
        violations.push({
          ...at,
          message: `gate .${gate.modifier}(${gate.condition}) depends on ${unknown.map((u) => `\`${u}\``).join(", ")}, which is not an env lane. A host or runtime probe skips silently wherever it is false; gate on an env var and assert the capability inside the suite.`,
        });
        continue;
      }
      if (envVars.length === 0) {
        violations.push({
          ...at,
          message: `gate .${gate.modifier}(${gate.condition}) reads no env var, so no CI job can turn it on.`,
        });
        continue;
      }
      if (envVars.includes(INTEGRATION_ENV) && !IT_FILE.test(path)) {
        violations.push({
          ...at,
          message: `gated on ${INTEGRATION_ENV} but not named *.it.test.ts: the integration job runs only \`bun test it.test\`, so this suite never runs. Move it into a *.it.test.ts file.`,
        });
        continue;
      }
      if (stepsSatisfying({ envVars, file: path, steps }).length === 0) {
        violations.push({
          ...at,
          message: `no CI step sets ${envVars.join(" + ")} and runs this file with \`bun test\`, so the suite is skipped everywhere. Add it to a CI step (see .github/workflows/pr-checks.yml, job integration).`,
        });
      }
    }
  }
  return violations;
}
