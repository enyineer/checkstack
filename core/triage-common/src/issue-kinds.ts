import { z } from "zod";

/**
 * Issue kinds are CONTRIBUTED: the plugin that owns a source declares its kind
 * (id, words, and how it interacts with other kinds on the same system), and
 * triage applies the rules generically. Triage (a platform plugin) never names
 * a domain kind, so a new capability adds its own kind without touching triage.
 */

/** A kind id: lowercase, `snake_case`, stable (it is part of what clients see). */
export const TRIAGE_ISSUE_KIND_ID = /^[a-z][a-z0-9_]{0,63}$/;

export const TriageIssueKindSchema = z
  .string()
  .regex(TRIAGE_ISSUE_KIND_ID)
  .describe("Issue kind id, contributed by the plugin that reports it (for example check or incident).");
export type TriageIssueKind = z.infer<typeof TriageIssueKindSchema>;

export interface TriageIssueKindDefinition {
  /** Stable id, see {@link TRIAGE_ISSUE_KIND_ID}. */
  id: TriageIssueKind;
  /** Row label on Home, sentence case ("Incident"). */
  label: string;
  /** What this kind is when it drives a system's verdict ("Open incident"). */
  reason: string;
  /** Label of the issue's link when it is the group's primary action ("Open incident"). */
  primaryActionLabel?: string;
  /**
   * While an issue of THIS kind is on a system, issues of these kinds are
   * expected: demoted to `info` with the `maintenance` status and flagged
   * `expectedDuringMaintenance` (still shown, never hidden).
   */
  demotes?: readonly TriageIssueKind[];
  /**
   * Issues of these kinds on the same system fold INTO the worst issue of THIS
   * kind (`foldedCount` adds up, unit "alerts"), unless they are worse than it.
   */
  absorbs?: readonly TriageIssueKind[];
}

/** Check a kind definition at declaration time (id format, no self reference). */
export function defineTriageIssueKind(
  definition: TriageIssueKindDefinition,
): TriageIssueKindDefinition {
  if (!TRIAGE_ISSUE_KIND_ID.test(definition.id)) {
    throw new Error(`Invalid triage issue kind id "${definition.id}"`);
  }
  for (const related of [...(definition.demotes ?? []), ...(definition.absorbs ?? [])]) {
    if (related === definition.id) {
      throw new Error(`Triage issue kind "${definition.id}" cannot demote or absorb itself`);
    }
  }
  return definition;
}

/** The fallback for an issue whose kind no source declared. */
export const OTHER_TRIAGE_ISSUE_KIND = defineTriageIssueKind({
  id: "other",
  label: "Other",
  reason: "Issue",
});
