import { declaringPluginId } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import type { DeclaringPlugin, StatusKind, Text } from "@checkstack/common";

/**
 * Issue kinds are CONTRIBUTED: the plugin that owns a source declares its kinds
 * (id, words, and how they interact with other kinds on the same system), and
 * triage applies the rules generically. Triage (a platform plugin) never names
 * a domain kind, so a new capability adds its own kind without touching triage.
 *
 * A kind id is PLUGIN-QUALIFIED (`<pluginId>.<kind>`, for example
 * `healthcheck.check`): the prefix says who owns it, two plugins can never
 * squat the same id, and `demotes` / `absorbs` reference other plugins' kinds
 * by their qualified id without any ambiguity. Triage verifies the prefix
 * against the plugin that registers the source.
 */

/** A qualified kind id: `<pluginId>.<kind>`, lowercase, stable (clients see it). */
export const TRIAGE_ISSUE_KIND_ID =
  /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.[a-z][a-z0-9_]{0,63}$/;

export const TriageIssueKindSchema = z
  .string()
  .regex(TRIAGE_ISSUE_KIND_ID)
  .describe(
    "Issue kind id, `<pluginId>.<kind>`, contributed by the plugin that reports it (for example healthcheck.check or incident.incident).",
  );
export type TriageIssueKind = z.infer<typeof TriageIssueKindSchema>;

export interface TriageIssueKindDefinition {
  /** Stable qualified id, see {@link TRIAGE_ISSUE_KIND_ID}. */
  id: TriageIssueKind;
  /** Row label on Home, sentence case ("Incident"). */
  label: Text;
  /** What this kind is when it drives a system's verdict ("Open incident"). */
  reason: Text;
  /** Label of the issue's link when it is the group's primary action ("Open incident"). */
  primaryActionLabel?: Text;
  /**
   * While an issue of THIS kind is on a system, issues of these kinds are
   * expected: demoted to `info` severity with {@link demotedStatus} and flagged
   * `expectedDuringMaintenance` (still shown, never hidden). Ids that no
   * installed source declares are ignored (the other plugin may be absent).
   */
  demotes?: readonly TriageIssueKind[];
  /**
   * The Porcelain status demoted issues stand for (a maintenance window says
   * `maintenance`). Omit for a neutral demotion (no status glyph).
   */
  demotedStatus?: StatusKind;
  /**
   * Issues of these kinds on the same system fold INTO the worst issue of THIS
   * kind (`foldedCount` adds up, unit "alerts"), unless they are worse than it.
   */
  absorbs?: readonly TriageIssueKind[];
  /**
   * Issues of this kind may say that a system is DOWN: only a kind that knows
   * whether the system answers (a health check) or that a person declared it
   * (an incident) sets this. Without it triage reads the issue as Degraded at
   * worst, whatever its severity: a missed SLO or a failing metric scrape is
   * not an outage.
   */
  canReportDown?: boolean;
  /**
   * Issues of this kind change the status VISITORS see on a public status page.
   * Set it only for a kind that says whether the service works right now: a
   * failing check, an incident, a maintenance window, or a problem of another
   * system this one needs. Without it the kind stays internal: signed-in pages
   * show it, a status page ignores it. A missed SLO is the typical internal
   * kind: the month's target can be missed while the service works fine.
   */
  countsForVisitors?: boolean;
  /**
   * One underlying object (same `dedupeKey`) can be on several systems (an
   * incident). Home then lists it ONCE, as its own row, instead of repeating it
   * on every system.
   */
  spansSystems?: boolean;
}

/** Check a kind definition at declaration time (id format, no self reference). */
export function defineTriageIssueKind({
  plugin,
  id,
  ...rest
}: Omit<TriageIssueKindDefinition, "id"> & {
  /** The plugin that reports the kind (its `pluginMetadata`). */
  plugin: DeclaringPlugin;
  /** Id within the plugin; the kind id is `<pluginId>.<id>`. */
  id: string;
}): TriageIssueKindDefinition {
  const pluginId = declaringPluginId({ plugin, what: "defineTriageIssueKind", args: { id } });
  const definition: TriageIssueKindDefinition = {
    ...rest,
    id: `${pluginId}.${id}`,
  };
  if (!TRIAGE_ISSUE_KIND_ID.test(definition.id)) {
    throw new Error(
      `Invalid triage issue kind id "${definition.id}": use "<pluginId>.<kind>"`,
    );
  }
  for (const related of [
    ...(definition.demotes ?? []),
    ...(definition.absorbs ?? []),
  ]) {
    if (!TRIAGE_ISSUE_KIND_ID.test(related)) {
      throw new Error(
        `Triage issue kind "${definition.id}" references "${related}": use a qualified "<pluginId>.<kind>" id`,
      );
    }
    if (related === definition.id) {
      throw new Error(
        `Triage issue kind "${definition.id}" cannot demote or absorb itself`,
      );
    }
  }
  return definition;
}

/**
 * Kind ids a set of definitions reference (`demotes` / `absorbs`) that no
 * definition in the set declares. A reference to an uninstalled plugin's kind
 * is legitimate (it simply never matches), so this is reported, not thrown.
 */
export function danglingKindReferences({
  kinds,
}: {
  kinds: readonly TriageIssueKindDefinition[];
}): Array<{ kind: TriageIssueKind; references: TriageIssueKind }> {
  const declared = new Set(kinds.map((kind) => kind.id));
  return kinds.flatMap((kind) =>
    [...(kind.demotes ?? []), ...(kind.absorbs ?? [])]
      .filter((related) => !declared.has(related))
      .map((related) => ({ kind: kind.id, references: related })),
  );
}

/** The fallback for an issue whose kind no source declared. */
export const OTHER_TRIAGE_ISSUE_KIND = defineTriageIssueKind({
  plugin: pluginMetadata,
  id: "other",
  label: "Other",
  reason: "Issue",
});
