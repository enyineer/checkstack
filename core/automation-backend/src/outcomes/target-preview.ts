/**
 * Handlers behind `automation.searchTargetOptions` and
 * `automation.previewTarget`, kept out of the router so they are testable
 * with fake providers.
 */
import { resolveText } from "@checkstack/common";
import {
  TARGET_PREVIEW_SYSTEMS_MAX,
  isSubjectTarget,
  type PreviewTargetInput,
  type PreviewTargetResult,
  type SearchTargetOptionsResult,
  type Target,
  type TargetDimension,
} from "@checkstack/automation-common";
import { targetForRun } from "./outcome-conditions";

/** What a subject target previews as without an example run. */
export const SUBJECT_UNRESOLVED_SUMMARY =
  "This run's system (resolved when the automation runs).";
import type { OutcomeRegistry } from "./outcome-registry";
import type { TargetReader } from "@checkstack/automation-backend-api";
import {
  namesById,
  resolveTarget,
  summarizeTargetPart,
  type TargetProviderLookup,
} from "./target-resolver";

const DIMENSION_LABEL: Record<TargetDimension, string> = {
  systems: "systems",
  groups: "groups",
  environments: "environments",
  teams: "teams",
};

export async function searchTargetOptions({
  input,
  providers,
  reader,
}: {
  input: {
    dimension: TargetDimension;
    query: string;
    limit: number;
    /** Look these ids up by id (caller-scoped) instead of searching. */
    ids?: ReadonlyArray<string>;
  };
  providers: TargetProviderLookup;
  reader: TargetReader;
}): Promise<SearchTargetOptionsResult> {
  const provider = providers.getProvider(input.dimension);
  if (!provider) {
    return {
      dimension: input.dimension,
      available: false,
      message: `No plugin on this instance provides ${DIMENSION_LABEL[input.dimension]} as an automation target.`,
      options: [],
    };
  }
  if (input.ids !== undefined) {
    // By id: the provider names only what the reader can see, in the
    // order asked, each id once.
    const ids = [...new Set(input.ids)];
    const named = new Map(
      (ids.length > 0 ? await provider.describe({ ids, reader }) : []).map(
        (option) => [option.id, option],
      ),
    );
    return {
      dimension: input.dimension,
      available: true,
      options: ids.flatMap((id) => {
        const option = named.get(id);
        return option ? [option] : [];
      }),
    };
  }
  const options = await provider.search({
    query: input.query.trim(),
    limit: input.limit,
    reader,
  });
  return {
    dimension: input.dimension,
    available: true,
    options: options.slice(0, input.limit),
  };
}

export async function previewTarget({
  input,
  providers,
  outcomes,
  reader,
  hasProviders,
}: {
  input: PreviewTargetInput;
  providers: TargetProviderLookup;
  outcomes: Pick<OutcomeRegistry, "getOutcome">;
  reader: TargetReader;
  /** Whether any target provider is registered on this instance. */
  hasProviders: boolean;
}): Promise<PreviewTargetResult> {
  const outcome = input.outcomeId
    ? outcomes.getOutcome(input.outcomeId)
    : undefined;
  const outcomeIssues =
    input.outcomeId && !outcome
      ? [
          {
            path: ["outcomeId"],
            message: `Unknown outcome "${input.outcomeId}". List the outcomes with listCapabilities.`,
          },
        ]
      : [];

  if (!hasProviders) {
    return {
      available: false,
      message:
        "No plugin on this instance provides automation targets, so a target matches no systems.",
      systems: [],
      systemCount: 0,
      truncated: false,
      hiddenCount: 0,
      dimensions: [],
      environmentScope: { exclude: [] },
      issues: outcomeIssues,
    };
  }

  // "This run's system": without an example run it resolves only when the
  // automation runs; with one, it previews that run's systems.
  let subject: PreviewTargetResult["subject"];
  let target: Target = input.target;
  if (isSubjectTarget(input.target)) {
    const exampleSystems = input.subjectSystems ?? [];
    if (exampleSystems.length === 0) {
      return {
        available: true,
        message: SUBJECT_UNRESOLVED_SUMMARY,
        systems: [],
        systemCount: 0,
        truncated: false,
        hiddenCount: 0,
        dimensions: [],
        environmentScope: {
          ...(input.target.environments?.length
            ? { include: [...input.target.environments] }
            : {}),
          exclude: [...(input.target.exclude?.environments ?? [])],
        },
        issues: outcomeIssues,
        subject: {
          resolved: false,
          summary:
            input.subjectSystems === undefined
              ? SUBJECT_UNRESOLVED_SUMMARY
              : "The example run has no system, so this condition uses its \"If the run has no system\" setting.",
        },
      };
    }
    target = targetForRun({ target: input.target, subject: { systems: exampleSystems } })!;
    subject = { resolved: true, summary: "" };
  }

  const resolved = await resolveTarget({
    target,
    providers,
    allowedDimensions: outcome?.targetDimensions,
    outcomeLabel: outcome ? resolveText(outcome.label) : undefined,
    reader,
  });

  // Names: matched systems (capped) plus every id a part lists, per
  // dimension, as the reader sees them.
  const listed = resolved.systemIds.slice(0, TARGET_PREVIEW_SYSTEMS_MAX);
  const systemsProvider = providers.getProvider("systems");
  const systemNames = namesById(
    systemsProvider && listed.length > 0
      ? await systemsProvider.describe({ ids: listed, reader })
      : [],
  );

  const dimensions = await Promise.all(
    resolved.parts.map(async (part) => {
      const provider = providers.getProvider(part.dimension);
      const names = namesById(
        provider && part.applied
          ? await provider.describe({ ids: part.ids, reader })
          : [],
      );
      return {
        dimension: part.dimension,
        role: part.role,
        ids: part.ids,
        systemCount: part.systemCount,
        unknownIds: part.unknownIds,
        summary: summarizeTargetPart({ part, names, providers }),
        names: part.ids.flatMap((id) => {
          const name = names.get(id);
          return name === undefined ? [] : [{ id, name }];
        }),
      };
    }),
  );

  let instanceCount: number | undefined;
  if (outcome?.instancesFor && resolved.issues.length === 0) {
    const instances = await outcome.instancesFor({
      systemIds: resolved.systemIds,
      environmentIds: resolved.environmentScope.include,
      excludeEnvironmentIds: resolved.environmentScope.exclude,
    });
    instanceCount = instances.length;
  }

  return {
    available: true,
    message:
      systemsProvider === undefined
        ? "No plugin provides systems as a target, so visibility cannot be checked and every match counts as hidden."
        : undefined,
    systems: listed.map((id) => ({ id, name: systemNames.get(id) ?? id })),
    systemCount: resolved.systemIds.length,
    truncated: resolved.systemIds.length > listed.length,
    hiddenCount: resolved.hiddenSystemIds.length,
    instanceCount,
    dimensions,
    environmentScope: resolved.environmentScope,
    issues: [...outcomeIssues, ...resolved.issues],
    ...(subject
      ? {
          subject: {
            resolved: true,
            summary: `In the example run, this run's ${
              resolved.systemIds.length === 1 ? "system is" : "systems are"
            } ${
              listed.length > 0
                ? listed.map((id) => systemNames.get(id) ?? id).join(", ")
                : "not visible to you"
            }.`,
          },
        }
      : {}),
  };
}
