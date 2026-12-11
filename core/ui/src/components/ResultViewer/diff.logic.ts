/**
 * Structural diff of two result envelopes ("what changed" between a run and
 * the last healthy run, or two picked runs). Arrays compare by index.
 */
import { childJsonPath, type ResultEnvelope, type ResultSection } from "@checkstack/common";
import { parseBody } from "./tree.logic";

export type ChangeKind = "added" | "removed" | "changed";

export interface ValueChange {
  sectionId: string;
  sectionLabel: string;
  path: string;
  change: ChangeKind;
  before?: unknown;
  after?: unknown;
}

export interface HeaderChange {
  sectionId: string;
  name: string;
  change: ChangeKind;
  before?: string;
  after?: string;
}

export interface TimingChange {
  id: string;
  label: string;
  before?: number;
  after?: number;
  deltaMs?: number;
}

export interface RuleFlip {
  ruleId: string;
  label: string;
  before: string;
  after: string;
}

export interface ResultDiff {
  verdict?: { before: ResultEnvelope["verdict"]; after: ResultEnvelope["verdict"] };
  durationDeltaMs?: number;
  timings: TimingChange[];
  headers: HeaderChange[];
  values: ValueChange[];
  rules: RuleFlip[];
  /** Sections present on only one side. */
  sections: Array<{ id: string; label: string; change: "added" | "removed" }>;
  /** True when the value diff hit `maxChanges` and stopped. */
  truncated: boolean;
}

/** Structured value of a section for diffing (parsed body, value). */
function structuredValue(section: ResultSection): { value: unknown } | undefined {
  if (section.kind === "value") return { value: section.value };
  if (section.kind === "body" && !section.binary) {
    const parsed = parseBody({ text: section.text, contentType: section.contentType });
    if (parsed.format !== "text") return { value: parsed.value };
    return { value: section.text };
  }
  if (section.kind === "stream") return { value: section.text };
  return undefined;
}

function isPlainContainer(value: unknown): value is Record<string, unknown> | unknown[] {
  return value !== null && typeof value === "object";
}

/** Walk two values and collect added / removed / changed leaf paths. */
export function diffValues({
  before,
  after,
  path = "$",
  maxChanges = 500,
}: {
  before: unknown;
  after: unknown;
  path?: string;
  maxChanges?: number;
}): { changes: Array<Omit<ValueChange, "sectionId" | "sectionLabel">>; truncated: boolean } {
  const changes: Array<Omit<ValueChange, "sectionId" | "sectionLabel">> = [];
  let truncated = false;
  const walk = (a: unknown, b: unknown, at: string) => {
    if (changes.length >= maxChanges) {
      truncated = true;
      return;
    }
    const aContainer = isPlainContainer(a);
    const bContainer = isPlainContainer(b);
    if (aContainer && bContainer && Array.isArray(a) === Array.isArray(b)) {
      const keys = new Set<string | number>();
      if (Array.isArray(a) && Array.isArray(b)) {
        for (let i = 0; i < Math.max(a.length, b.length); i++) keys.add(i);
      } else {
        for (const key of Object.keys(a)) keys.add(key);
        for (const key of Object.keys(b)) keys.add(key);
      }
      for (const key of keys) {
        const childPath = childJsonPath({ parent: at, key });
        const aRecord = a as Record<string | number, unknown>;
        const bRecord = b as Record<string | number, unknown>;
        const inA = Array.isArray(a) ? (key as number) < a.length : Object.hasOwn(a, key);
        const inB = Array.isArray(b) ? (key as number) < b.length : Object.hasOwn(b, key);
        if (inA && !inB) changes.push({ path: childPath, change: "removed", before: aRecord[key] });
        else if (!inA && inB) changes.push({ path: childPath, change: "added", after: bRecord[key] });
        else walk(aRecord[key], bRecord[key], childPath);
        if (changes.length >= maxChanges) {
          truncated = true;
          return;
        }
      }
      return;
    }
    if (!Object.is(a, b) && JSON.stringify(a) !== JSON.stringify(b)) {
      changes.push({ path: at, change: "changed", before: a, after: b });
    }
  };
  walk(before, after, path);
  return { changes, truncated };
}

function ruleLabel(rule: NonNullable<ResultEnvelope["rules"]>[number]): string {
  const subject = rule.jsonPath ?? rule.label ?? rule.field;
  return `${subject} ${rule.operator}${rule.value === undefined ? "" : ` ${JSON.stringify(rule.value)}`}`;
}

/**
 * Diff `after` (usually the selected run) against `before` (the comparison,
 * e.g. the last healthy run).
 */
export function diffResultEnvelopes({
  before,
  after,
  maxChanges = 500,
}: {
  before: ResultEnvelope;
  after: ResultEnvelope;
  maxChanges?: number;
}): ResultDiff {
  const diff: ResultDiff = {
    timings: [],
    headers: [],
    values: [],
    rules: [],
    sections: [],
    truncated: false,
  };
  if (before.verdict !== after.verdict) {
    diff.verdict = { before: before.verdict, after: after.verdict };
  }
  if (before.durationMs !== undefined && after.durationMs !== undefined) {
    diff.durationDeltaMs = after.durationMs - before.durationMs;
  }

  const phases = new Map<string, TimingChange>();
  for (const phase of before.timings?.phases ?? []) {
    phases.set(phase.id, { id: phase.id, label: phase.label, before: phase.ms });
  }
  for (const phase of after.timings?.phases ?? []) {
    const existing = phases.get(phase.id) ?? { id: phase.id, label: phase.label };
    phases.set(phase.id, { ...existing, after: phase.ms });
  }
  diff.timings = [...phases.values()].map((phase) => ({
    ...phase,
    ...(phase.before !== undefined && phase.after !== undefined
      ? { deltaMs: phase.after - phase.before }
      : {}),
  }));

  const beforeSections = new Map(before.sections.map((section) => [section.id, section]));
  const afterSections = new Map(after.sections.map((section) => [section.id, section]));
  for (const [id, section] of beforeSections) {
    if (!afterSections.has(id)) diff.sections.push({ id, label: section.label, change: "removed" });
  }
  for (const [id, section] of afterSections) {
    const previous = beforeSections.get(id);
    if (!previous) {
      diff.sections.push({ id, label: section.label, change: "added" });
      continue;
    }
    if (section.kind === "headers" && previous.kind === "headers") {
      const a = new Map(previous.entries.map(([name, value]) => [name.toLowerCase(), value]));
      const b = new Map(section.entries.map(([name, value]) => [name.toLowerCase(), value]));
      for (const [name, value] of a) {
        if (!b.has(name)) diff.headers.push({ sectionId: id, name, change: "removed", before: value });
        else if (b.get(name) !== value) {
          diff.headers.push({ sectionId: id, name, change: "changed", before: value, after: b.get(name) });
        }
      }
      for (const [name, value] of b) {
        if (!a.has(name)) diff.headers.push({ sectionId: id, name, change: "added", after: value });
      }
      continue;
    }
    const a = structuredValue(previous);
    const b = structuredValue(section);
    if (!a || !b) continue;
    const remaining = maxChanges - diff.values.length;
    if (remaining <= 0) {
      diff.truncated = true;
      continue;
    }
    const result = diffValues({ before: a.value, after: b.value, maxChanges: remaining });
    diff.values.push(
      ...result.changes.map((change) => ({ ...change, sectionId: id, sectionLabel: section.label })),
    );
    if (result.truncated) diff.truncated = true;
  }

  const beforeRules = new Map((before.rules ?? []).map((rule) => [rule.ruleId, rule]));
  for (const rule of after.rules ?? []) {
    const previous = beforeRules.get(rule.ruleId);
    if (previous && previous.state !== rule.state) {
      diff.rules.push({ ruleId: rule.ruleId, label: ruleLabel(rule), before: previous.state, after: rule.state });
    }
  }
  return diff;
}

/** Whether a diff has anything to show. */
export function diffIsEmpty(diff: ResultDiff): boolean {
  return (
    diff.verdict === undefined &&
    diff.timings.every((timing) => (timing.deltaMs ?? 0) === 0 && timing.before !== undefined && timing.after !== undefined) &&
    diff.headers.length === 0 &&
    diff.values.length === 0 &&
    diff.rules.length === 0 &&
    diff.sections.length === 0
  );
}
