/**
 * Pure logic of the editor's docked Test panel: the "Test as" defaults, when
 * a sample goes stale, the per-check-item sample values the rules evaluate
 * against, and the "Tested from ..." header. See `test-panel.logic.test.ts`.
 */
import type { ResultEnvelope } from "@checkstack/common";
import { formatCompactAgo } from "@checkstack/ui";
import { z } from "zod";

/** Where a test runs: as a system's environment, from a location. */
export interface TestContext {
  systemId?: string;
  environmentId?: string;
  /** Satellite id; `undefined` = the Checkstack server ("Local"). */
  satelliteId?: string;
}

/**
 * Default "Test as": the first assigned system's first environment, from
 * Local. Without systems nothing is preselected.
 */
export function defaultTestContext({
  systemIds,
  environments,
}: {
  /** Assigned systems, in table order. */
  systemIds: ReadonlyArray<string>;
  environments: ReadonlyArray<{ id: string; systemIds: ReadonlyArray<string> }>;
}): TestContext {
  const systemId = systemIds[0];
  if (!systemId) return {};
  const environment = environments.find((candidate) => candidate.systemIds.includes(systemId));
  return { systemId, ...(environment ? { environmentId: environment.id } : {}) };
}

/**
 * What a sample depends on: the strategy, its config and each check item's
 * config (NOT the rules, which re-evaluate live), plus the test context.
 */
export function sampleFingerprint({
  strategyId,
  strategyConfig,
  collectors,
  context,
}: {
  strategyId: string | undefined;
  strategyConfig: Record<string, unknown>;
  collectors: ReadonlyArray<{ id: string; collectorId: string; config: Record<string, unknown> }>;
  context: TestContext;
}): string {
  return JSON.stringify({
    strategyId,
    strategyConfig,
    items: collectors.map((entry) => [entry.id, entry.collectorId, entry.config]),
    context: [context.systemId ?? null, context.environmentId ?? null, context.satelliteId ?? null],
  });
}

const ResultValuesSchema = z.record(z.string(), z.unknown());

/**
 * The result values of one check item, or `undefined`: its value section
 * plus the fields captured into their own sections (`<entry>:<field>`). A
 * captured body (an HTTP response body) is NOT in the value section, so
 * without merging it back every rule on the body (the ones a pick in the body
 * adds) read "not found" against a sample that plainly has the value. A body
 * is its text (the evaluator parses JSON for a JSONPath, like the server);
 * a cut or binary body is left out (it is not the value the server graded);
 * headers become a name -> value record.
 */
export function sampleValuesFor({
  result,
  entryId,
}: {
  result: ResultEnvelope | undefined;
  entryId: string;
}): Record<string, unknown> | undefined {
  const section = result?.sections.find((candidate) => candidate.id === entryId && candidate.kind === "value");
  if (!section || section.kind !== "value") return undefined;
  const parsed = ResultValuesSchema.safeParse(section.value);
  if (!parsed.success) return undefined;
  const values: Record<string, unknown> = { ...parsed.data };
  const prefix = `${entryId}:`;
  for (const captured of result?.sections ?? []) {
    if (!captured.id.startsWith(prefix)) continue;
    const field = captured.id.slice(prefix.length);
    if (!field) continue;
    if (captured.kind === "body") {
      if (!captured.binary && captured.truncatedAt === undefined) values[field] = captured.text;
    } else if (captured.kind === "headers") {
      values[field] = Object.fromEntries(captured.entries);
    }
  }
  return values;
}

/** "Tested from Local, Production, 2 min ago". */
export function describeTestedFrom({
  result,
  testedAt,
  now,
}: {
  result: ResultEnvelope;
  testedAt: number;
  now: number;
}): string {
  const parts = [result.location?.label ?? "Local"];
  if (result.environment) parts.push(result.environment.label);
  return `Tested from ${parts.join(", ")}, ${formatCompactAgo({ from: new Date(testedAt), now: new Date(now) })}`;
}

/**
 * Max height of the docked Test panel. The panel is `sticky` inside the
 * app's scrolling `<main>` (below the app header), NOT the viewport, so a
 * `100vh` cap overflows the screen and clips the result with no scrollbar.
 * The cap is the scroll container's visible height minus the sticky top
 * offset and a bottom gap; never below `min`.
 */
export function dockedPanelMaxHeight({
  scrollParentHeight,
  stickyTop,
  bottomGap,
  min = 240,
}: {
  scrollParentHeight: number;
  stickyTop: number;
  bottomGap: number;
  min?: number;
}): number {
  return Math.max(min, Math.floor(scrollParentHeight - stickyTop - bottomGap));
}

/**
 * Whether "Test now" can run, and why not. Testing a SAVED check merges its
 * stored secrets, so the backend admits it only for a check the person can
 * manage: a read-only viewer gets the reason instead of a button that 403s.
 */
export function testAvailability({
  typePicked,
  mayTest,
  canManageCheck,
  configValid,
}: {
  typePicked: boolean;
  /** The contract verdict: may manage some health check (or create one). */
  mayTest: boolean;
  /** Create mode, or edit mode on a check the person can manage. */
  canManageCheck: boolean;
  configValid: boolean;
}): { canRun: true } | { canRun: false; reason: string } {
  if (!typePicked) return { canRun: false, reason: "Choose what to check first." };
  if (!mayTest) return { canRun: false, reason: "You cannot test health checks." };
  if (!canManageCheck) return { canRun: false, reason: "You can only test a health check you can edit." };
  if (!configValid) return { canRun: false, reason: "Fix the check type's settings first." };
  return { canRun: true };
}

/**
 * The note after a test that ran without the rules the user has not finished
 * ("Tested without 1 unfinished rule: HTTP request: Rule 1 in group "Any of":
 * enter the expected value."), or undefined when every rule ran.
 */
export function skippedRulesNote({
  skipped,
}: {
  skipped: readonly string[];
}): string | undefined {
  if (skipped.length === 0) return undefined;
  const count = skipped.length === 1 ? "1 unfinished rule" : `${skipped.length} unfinished rules`;
  return `Tested without ${count}: ${skipped.join("; ")}.`;
}
