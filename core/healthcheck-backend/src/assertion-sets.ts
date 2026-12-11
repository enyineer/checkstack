import type { CollectorRegistry } from "@checkstack/backend-api";
import {
  normalizeAssertionSet,
  validateAssertionSet,
  type AssertionSetInputSchema,
} from "@checkstack/common";
import type { CollectorConfigEntry } from "@checkstack/healthcheck-common";
import { ORPCError } from "@orpc/server";
import type { z } from "zod";

/** A save-time problem with a collector's rules. */
export interface AssertionSetIssue {
  path: Array<string | number>;
  message: string;
}

type EntryWithAssertions = {
  collectorId: string;
  assertions?: z.input<typeof AssertionSetInputSchema>;
};

/**
 * Assign stable ids and defaults to every collector entry's rule set. Every
 * write path (editor, AI, GitOps) runs this so stored sets are always the
 * full v2 shape with ids the runs viewer and analytics key on.
 */
export function normalizeCollectorEntries<T extends EntryWithAssertions>(
  collectors: ReadonlyArray<T> | undefined,
): T[] | undefined {
  if (!collectors) return undefined;
  return collectors.map((entry) =>
    entry.assertions === undefined
      ? entry
      : { ...entry, assertions: normalizeAssertionSet(entry.assertions) },
  );
}

/**
 * Validate every collector's rules against its result contract: the field
 * must be assertable, the JSONPath must parse, a pattern must compile and be
 * safe, values must fit the expected type. Returns every issue at once.
 */
export function collectAssertionSetIssues({
  collectors,
  collectorRegistry,
}: {
  collectors: ReadonlyArray<EntryWithAssertions> | undefined;
  collectorRegistry: Pick<CollectorRegistry, "getCollector">;
}): AssertionSetIssue[] {
  const issues: AssertionSetIssue[] = [];
  for (const [index, entry] of (collectors ?? []).entries()) {
    if (!entry.assertions || entry.assertions.length === 0) continue;
    const registered = collectorRegistry.getCollector(entry.collectorId);
    const set = normalizeAssertionSet(entry.assertions);
    const found = validateAssertionSet({
      set,
      assertable: registered?.collector.resultContract.toDto().assertable,
    });
    for (const issue of found) {
      issues.push({
        path: ["collectors", index, "assertions", ...issue.path],
        message: issue.message,
      });
    }
  }
  return issues;
}

/** Throw a BAD_REQUEST listing every rule issue (create/update paths). */
export function assertValidAssertionSets(args: {
  collectors: ReadonlyArray<EntryWithAssertions> | undefined;
  collectorRegistry: Pick<CollectorRegistry, "getCollector">;
}): void {
  const issues = collectAssertionSetIssues(args);
  if (issues.length === 0) return;
  throw new ORPCError("BAD_REQUEST", {
    message: `Invalid rules: ${issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ")}`,
    data: { issues },
  });
}

/** Re-type normalized entries for storage. */
export function normalizedEntries(
  collectors: CollectorConfigEntry[] | undefined,
): CollectorConfigEntry[] | undefined {
  return normalizeCollectorEntries(collectors);
}
