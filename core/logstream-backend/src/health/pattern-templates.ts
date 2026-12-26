/**
 * Resolve log pattern ids to their templates in ONE query, for the run
 * explanation of an OLD run whose stored result lacks the `pattern` field.
 *
 * A pattern-occurrence / pattern-metric collector's config carries only the
 * `patternId`; the template lives on the `log_patterns` row. `describeInstance`
 * names the instance by the template, so a run recorded before the evidence
 * field existed needs it looked up from the CURRENT config. The explanation
 * builder asks the collector once with every instance's config
 * (`CollectorStrategy.resolveInstanceText`), which calls this with all ids at
 * once - never one query per instance.
 */
import type { SafeDatabase } from "@checkstack/backend-api";
import { inArray } from "drizzle-orm";
import * as schema from "../schema";
import { logPatterns } from "../schema";

/** Resolve several pattern ids to their templates in one query. */
export type ResolvePatternTemplates = (
  patternIds: ReadonlyArray<string>,
) => Promise<Map<string, string>>;

/** Build the DB-backed batch resolver (one `IN (...)` query per call). */
export function createPatternTemplateResolver({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): ResolvePatternTemplates {
  return async (patternIds) => {
    const unique = [...new Set(patternIds)].filter((id) => id.length > 0);
    if (unique.length === 0) return new Map();
    const rows = await db
      .select({ id: logPatterns.id, template: logPatterns.template })
      .from(logPatterns)
      .where(inArray(logPatterns.id, unique));
    return new Map(rows.map((row) => [row.id, row.template]));
  };
}
