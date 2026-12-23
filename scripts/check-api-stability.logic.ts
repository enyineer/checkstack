/**
 * Pure logic of the API stability check (`bun run check:api-stability`).
 *
 * Every plugin contract version is snapshotted to
 * `api-snapshots/<plugin>.v<N>.json` (procedure names, operation type, input
 * and output JSON Schema, deprecation). The check compares the live contracts
 * with the committed snapshots:
 *
 * - removing a procedure, changing its operation type, or making an
 *   INCOMPATIBLE schema change inside an existing version is BREAKING and
 *   fails: ship it as a new contract version instead;
 * - additive changes (new procedure, new optional input field, new output
 *   field, deprecation marker) only require regenerating the snapshot;
 * - a version that no longer exists is fine only when a higher version of the
 *   plugin exists (it was retired by a bump).
 */

export interface ProcedureSnapshot {
  operationType: "query" | "mutation" | "unknown";
  input: unknown;
  output: unknown;
  deprecated?: { since: string; removeIn?: string; use?: string };
}

export interface ContractSnapshot {
  pluginId: string;
  version: number;
  procedures: Record<string, ProcedureSnapshot>;
}

export interface BreakingChange {
  pluginId: string;
  version: number;
  procedure?: string;
  message: string;
}

type Json = Record<string, unknown>;

const ANNOTATION_KEYS = new Set([
  "description",
  "title",
  "examples",
  "example",
  "default",
  "deprecated",
  "$comment",
  "readOnly",
  "writeOnly",
  "contentEncoding",
  "contentMediaType",
]);

/** Keywords whose keys are names the contract chose (a field may be called `title`), never annotations. */
const NAME_MAP_KEYS = new Set(["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"]);

function isJson(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Stable JSON string without documentation-only annotations. */
export function canonicalize(value: unknown): string {
  const strip = ({ node, names }: { node: unknown; names: boolean }): unknown => {
    if (Array.isArray(node)) return node.map((child) => strip({ node: child, names: false }));
    if (!isJson(node)) return node;
    const out: Json = {};
    for (const key of Object.keys(node).toSorted()) {
      if (!names && ANNOTATION_KEYS.has(key)) continue;
      out[key] = strip({ node: node[key], names: !names && NAME_MAP_KEYS.has(key) });
    }
    return out;
  };
  return JSON.stringify(strip({ node: value, names: false }));
}

function typesOf(schema: Json): string[] | undefined {
  const type = schema.type;
  if (typeof type === "string") return [type];
  if (Array.isArray(type)) return type.filter((t) => typeof t === "string");
  return undefined;
}

function variantsOf(schema: Json): Json[] | undefined {
  const raw = schema.anyOf ?? schema.oneOf;
  if (!Array.isArray(raw)) return undefined;
  return raw.filter((item): item is Json => isJson(item));
}

/**
 * Whether every value `from` describes is also described by `to`
 * (`from` is a subset of `to`). Conservative: when the shapes cannot be
 * compared structurally it falls back to canonical equality, so an
 * unrecognized change is reported rather than missed.
 */
export function isSubset({
  from,
  to,
  path,
  problems,
}: {
  from: unknown;
  to: unknown;
  path: string;
  problems: string[];
}): boolean {
  if (to === true || to === undefined || (isJson(to) && Object.keys(to).length === 0)) {
    return true;
  }
  if (!isJson(from) || !isJson(to)) {
    if (canonicalize(from) === canonicalize(to)) return true;
    problems.push(`${path || "(root)"}: schema changed`);
    return false;
  }

  const fromVariants = variantsOf(from);
  if (fromVariants) {
    return fromVariants.every((variant) =>
      isSubset({ from: variant, to, path, problems }),
    );
  }
  const toVariants = variantsOf(to);
  if (toVariants) {
    const ok = toVariants.some((variant) =>
      isSubset({ from, to: variant, path, problems: [] }),
    );
    if (!ok) problems.push(`${path || "(root)"}: no longer matches any accepted variant`);
    return ok;
  }

  let ok = true;

  const fromTypes = typesOf(from);
  const toTypes = typesOf(to);
  if (fromTypes && toTypes) {
    const widened = (t: string) =>
      toTypes.includes(t) || (t === "integer" && toTypes.includes("number"));
    const missing = fromTypes.filter((t) => !widened(t));
    if (missing.length > 0) {
      problems.push(
        `${path || "(root)"}: type ${missing.join("|")} is no longer allowed (now ${toTypes.join("|")})`,
      );
      return false;
    }
  } else if (toTypes && !fromTypes) {
    problems.push(`${path || "(root)"}: now restricted to type ${toTypes.join("|")}`);
    return false;
  }

  if (Array.isArray(to.enum)) {
    const allowed = new Set(to.enum.map((v) => JSON.stringify(v)));
    const fromValues = Array.isArray(from.enum)
      ? from.enum
      : from.const === undefined
        ? undefined
        : [from.const];
    if (fromValues) {
      for (const value of fromValues) {
        if (!allowed.has(JSON.stringify(value))) {
          problems.push(`${path || "(root)"}: value ${JSON.stringify(value)} is no longer allowed`);
          ok = false;
        }
      }
    } else {
      problems.push(`${path || "(root)"}: now restricted to an enum`);
      ok = false;
    }
  } else if (to.const !== undefined && canonicalize(from.const) !== canonicalize(to.const)) {
    problems.push(`${path || "(root)"}: now restricted to a constant`);
    ok = false;
  }

  if (typeof to.minimum === "number" && !(typeof from.minimum === "number" && from.minimum >= to.minimum)) {
    problems.push(`${path || "(root)"}: minimum tightened`);
    ok = false;
  }
  if (typeof to.maximum === "number" && !(typeof from.maximum === "number" && from.maximum <= to.maximum)) {
    problems.push(`${path || "(root)"}: maximum tightened`);
    ok = false;
  }
  if (typeof to.minLength === "number" && !(typeof from.minLength === "number" && from.minLength >= to.minLength)) {
    problems.push(`${path || "(root)"}: minLength tightened`);
    ok = false;
  }
  if (typeof to.maxLength === "number" && !(typeof from.maxLength === "number" && from.maxLength <= to.maxLength)) {
    problems.push(`${path || "(root)"}: maxLength tightened`);
    ok = false;
  }
  if (typeof to.pattern === "string" && from.pattern !== to.pattern) {
    problems.push(`${path || "(root)"}: pattern changed`);
    ok = false;
  }

  // Objects: every property `from` may carry must be allowed by `to`, and
  // `to` must not require anything `from` did not.
  const fromProps = isJson(from.properties) ? from.properties : undefined;
  const toProps = isJson(to.properties) ? to.properties : undefined;
  const fromRequired = new Set(Array.isArray(from.required) ? (from.required as string[]) : []);
  const toRequired = new Set(Array.isArray(to.required) ? (to.required as string[]) : []);
  for (const name of toRequired) {
    if (!fromRequired.has(name)) {
      problems.push(`${path}.${name}: became required`);
      ok = false;
    }
  }
  if (fromProps) {
    for (const [name, child] of Object.entries(fromProps)) {
      const target = toProps?.[name];
      if (target === undefined) {
        // Absent from `to`: fine only when `to` is open-ended for it.
        if (to.additionalProperties === false) {
          problems.push(`${path}.${name}: property removed`);
          ok = false;
        }
        continue;
      }
      if (!isSubset({ from: child, to: target, path: `${path}.${name}`, problems })) {
        ok = false;
      }
    }
  }
  if ((isJson(from.items) || isJson(to.items)) && 
      isJson(from.items) &&
      isJson(to.items) &&
      !isSubset({ from: from.items, to: to.items, path: `${path}[]`, problems })
    ) {
      ok = false;
    }
  return ok;
}

/** An input change is compatible when everything the old input accepted is still accepted. */
export function compareInput({
  previous,
  current,
}: {
  previous: unknown;
  current: unknown;
}): string[] {
  if (previous === null || current === null) {
    return previous === current
      ? []
      : current === null
        ? []
        : ["input: a previously unconstrained input is now validated"];
  }
  const problems: string[] = [];
  isSubset({ from: previous, to: current, path: "input", problems });
  return problems;
}

/**
 * An output change is compatible when everything the new output can return
 * still fits what the old output described (new fields are fine; removed or
 * widened ones are not).
 */
export function compareOutput({
  previous,
  current,
}: {
  previous: unknown;
  current: unknown;
}): string[] {
  if (previous === null) return [];
  if (current === null) return ["output: the response schema was removed"];
  const problems: string[] = [];
  const [prev, curr] = [previous, current];
  // Subset in the OTHER direction, but additive object properties are fine:
  // so walk the old schema and require each of its properties to survive.
  checkOutputCompatible({ previous: prev, current: curr, path: "output", problems });
  return problems;
}

function checkOutputCompatible({
  previous,
  current,
  path,
  problems,
}: {
  previous: unknown;
  current: unknown;
  path: string;
  problems: string[];
}): void {
  if (!isJson(previous) || !isJson(current)) {
    if (canonicalize(previous) !== canonicalize(current)) {
      problems.push(`${path}: schema changed`);
    }
    return;
  }
  const prevVariants = variantsOf(previous);
  const currVariants = variantsOf(current);
  if (prevVariants || currVariants) {
    // Each NEW variant must be explainable by some OLD variant.
    const oldSet = prevVariants ?? [previous];
    for (const variant of currVariants ?? [current]) {
      const fits = oldSet.some((old) => {
        const sub: string[] = [];
        checkOutputCompatible({ previous: old, current: variant, path, problems: sub });
        return sub.length === 0;
      });
      if (!fits) problems.push(`${path}: a response variant is no longer covered by the old schema`);
    }
    return;
  }
  const prevTypes = typesOf(previous);
  const currTypes = typesOf(current);
  if (prevTypes && currTypes) {
    const covered = (t: string) =>
      prevTypes.includes(t) || (t === "integer" && prevTypes.includes("number"));
    const extra = currTypes.filter((t) => !covered(t));
    if (extra.length > 0) {
      problems.push(`${path}: may now return type ${extra.join("|")}`);
      return;
    }
  } else if (prevTypes && !currTypes) {
    problems.push(`${path}: type constraint ${prevTypes.join("|")} was dropped`);
    return;
  }
  if (Array.isArray(previous.enum) && !Array.isArray(current.enum)) {
    problems.push(`${path}: the enum constraint was dropped`);
  }
  const prevProps = isJson(previous.properties) ? previous.properties : {};
  const currProps = isJson(current.properties) ? current.properties : {};
  const prevRequired = new Set(Array.isArray(previous.required) ? (previous.required as string[]) : []);
  const currRequired = new Set(Array.isArray(current.required) ? (current.required as string[]) : []);
  for (const name of prevRequired) {
    if (!currRequired.has(name)) {
      problems.push(`${path}.${name}: no longer always present`);
    }
  }
  for (const [name, child] of Object.entries(prevProps)) {
    const next = currProps[name];
    if (next === undefined) {
      problems.push(`${path}.${name}: property removed`);
      continue;
    }
    checkOutputCompatible({ previous: child, current: next, path: `${path}.${name}`, problems });
  }
  if (isJson(previous.items) && isJson(current.items)) {
    checkOutputCompatible({ previous: previous.items, current: current.items, path: `${path}[]`, problems });
  }
}

/**
 * Compare one contract version's committed snapshot with the live one and
 * list the BREAKING differences (additive ones are not reported here).
 */
export function findBreakingChanges({
  previous,
  current,
}: {
  previous: ContractSnapshot;
  current: ContractSnapshot;
}): BreakingChange[] {
  const out: BreakingChange[] = [];
  const base = { pluginId: previous.pluginId, version: previous.version };
  for (const [name, before] of Object.entries(previous.procedures)) {
    const after = current.procedures[name];
    if (!after) {
      out.push({
        ...base,
        procedure: name,
        message: "procedure removed without a version bump",
      });
      continue;
    }
    if (
      before.operationType !== after.operationType &&
      before.operationType !== "unknown" &&
      after.operationType !== "unknown"
    ) {
      out.push({
        ...base,
        procedure: name,
        message: `operation type changed from ${before.operationType} to ${after.operationType}`,
      });
    }
    for (const problem of compareInput({ previous: before.input, current: after.input })) {
      out.push({ ...base, procedure: name, message: `incompatible input change: ${problem}` });
    }
    for (const problem of compareOutput({ previous: before.output, current: after.output })) {
      out.push({ ...base, procedure: name, message: `incompatible output change: ${problem}` });
    }
  }
  return out;
}

export interface StabilityReport {
  /** Breaking changes inside a version that was not bumped. */
  breaking: BreakingChange[];
  /** Snapshot files that differ only additively (regenerate to accept). */
  drifted: string[];
  /** Live versions with no snapshot yet (regenerate to create). */
  missing: string[];
  /** Snapshotted versions that vanished without a higher version replacing them. */
  vanished: string[];
}

export function snapshotFileName({
  pluginId,
  version,
}: {
  pluginId: string;
  version: number;
}): string {
  return `${pluginId}.v${version}.json`;
}

function key(s: { pluginId: string; version: number }): string {
  return `${s.pluginId}@${s.version}`;
}

/** Compare every live snapshot with the committed ones. */
export function compareAllSnapshots({
  committed,
  live,
}: {
  committed: ContractSnapshot[];
  live: ContractSnapshot[];
}): StabilityReport {
  const report: StabilityReport = { breaking: [], drifted: [], missing: [], vanished: [] };
  const committedByKey = new Map(committed.map((s) => [key(s), s]));
  const liveByKey = new Map(live.map((s) => [key(s), s]));

  for (const snapshot of live) {
    const before = committedByKey.get(key(snapshot));
    const file = snapshotFileName(snapshot);
    if (!before) {
      report.missing.push(file);
      continue;
    }
    report.breaking.push(...findBreakingChanges({ previous: before, current: snapshot }));
    if (canonicalizeSnapshot(before) !== canonicalizeSnapshot(snapshot)) {
      report.drifted.push(file);
    }
  }
  for (const before of committed) {
    if (liveByKey.has(key(before))) continue;
    const highest = Math.max(
      0,
      ...live.filter((s) => s.pluginId === before.pluginId).map((s) => s.version),
    );
    if (highest <= before.version) report.vanished.push(snapshotFileName(before));
  }
  return report;
}

/** Full-fidelity string (annotations included) so doc/deprecation changes count as drift. */
export function canonicalizeSnapshot(snapshot: ContractSnapshot): string {
  const sort = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map((child) => sort(child));
    if (!isJson(node)) return node;
    const out: Json = {};
    for (const key of Object.keys(node).toSorted()) out[key] = sort(node[key]);
    return out;
  };
  return JSON.stringify(sort(snapshot));
}

/**
 * True while the platform is on the way to (or at) 1.0.0: any 0.x release and
 * every 1.0.x release including its candidates. From 1.1.0 on, deprecating a v1
 * procedure is the normal post-1.0 policy.
 */
export function isPreOneOneRelease({ releaseVersion }: { releaseVersion: string }): boolean {
  const [core = ""] = releaseVersion.split("-");
  const [major, minor] = core.split(".").map(Number);
  if (major === undefined || minor === undefined) return false;
  if (Number.isNaN(major) || Number.isNaN(minor)) return false;
  return major === 0 || (major === 1 && minor === 0);
}

/**
 * Version 1 of a contract is what 1.0.0 freezes, so it must ship with no
 * deprecated procedure: a deprecation is removed (with its callers) before the
 * release, never carried into it. Returns one message per offending procedure;
 * empty once the release is past 1.0.x.
 */
export function findDeprecatedInFirstRelease({
  snapshots,
  releaseVersion,
}: {
  snapshots: ContractSnapshot[];
  releaseVersion: string;
}): string[] {
  if (!isPreOneOneRelease({ releaseVersion })) return [];
  const out: string[] = [];
  for (const snapshot of snapshots) {
    if (snapshot.version !== 1) continue;
    for (const [name, def] of Object.entries(snapshot.procedures)) {
      if (!def.deprecated) continue;
      out.push(
        `${snapshot.pluginId} v1.${name} is deprecated${def.deprecated.use ? ` (use ${def.deprecated.use})` : ""}; remove it and migrate its callers before 1.0.0`,
      );
    }
  }
  return out;
}
