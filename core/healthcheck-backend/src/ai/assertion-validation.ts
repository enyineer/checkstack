import {
  normalizeAssertionSet,
  validateAssertionSet,
  type CollectorResultContractDto,
} from "@checkstack/common";
import type { AssertionSetInputSchema } from "@checkstack/common";
import type { z } from "zod";

/**
 * Validate every collector's rules in an AI draft against the collector's
 * RESULT CONTRACT, with the exact validator the editor and save path use
 * (`validateAssertionSet` from `@checkstack/common`).
 *
 * WHY this exists at propose time: a model that guesses (e.g. `field:
 * "status", operator: "eq"` instead of `field: "statusCode", operator:
 * "equals"`) must get a precise, self-correcting error listing the assertable
 * fields BEFORE the confirm card, not a rejected write after it.
 */

/** A structured validation issue, mirroring `validateConfiguration` errors. */
export interface AssertionIssue {
  path: Array<string | number>;
  message: string;
}

/** The part of a collector entry rule validation reads. */
export interface EntryWithAssertions {
  collectorId: string;
  assertions?: z.input<typeof AssertionSetInputSchema>;
}

/**
 * Validate every rule on every collector: THE one implementation behind the
 * AI dry run (`healthcheck.propose`), `validateConfiguration` (so the editor
 * and the GitOps `Healthcheck` kind) and the create/update write paths.
 * `contractsById` maps a collector id to its result contract DTO (from
 * `getCollectors` or the collector registry); a collector with no known
 * contract only gets the shape checks (JSONPath, pattern, value). Returns one
 * issue per problem; an empty array means every rule is valid.
 */
export function validateCollectorAssertions({
  collectors,
  contractsById,
}: {
  collectors: ReadonlyArray<EntryWithAssertions> | undefined;
  contractsById: Pick<ReadonlyMap<string, CollectorResultContractDto>, "get">;
}): AssertionIssue[] {
  const issues: AssertionIssue[] = [];
  for (const [collectorIndex, entry] of (collectors ?? []).entries()) {
    if (!entry.assertions?.length) continue;
    const contract = contractsById.get(entry.collectorId);
    const found = validateAssertionSet({
      set: normalizeAssertionSet(entry.assertions),
      assertable: contract?.assertable,
    });
    for (const issue of found) {
      issues.push({
        path: ["collectors", collectorIndex, "assertions", ...issue.path],
        message: issue.message,
      });
    }
  }
  return issues;
}
