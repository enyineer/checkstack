import type {
  EscalationLevelInput,
  LayerInput,
} from "@checkstack/oncall-common";

/** What a schedule write needs to know about a registered provider. */
export type ProviderLookup = (
  id: string,
) => { kind: "builtin" | "external"; mirrorsSchedules: boolean } | undefined;

/**
 * Pure checks of a schedule write that need no I/O. Returns the first problem
 * as a sentence a person can act on, or null when the input is consistent.
 */
export function scheduleInputIssue({
  providerId,
  externalScheduleId,
  layers,
  lookupProvider,
}: {
  providerId: string;
  externalScheduleId: string | null | undefined;
  layers: readonly LayerInput[] | undefined;
  lookupProvider: ProviderLookup;
}): string | null {
  const provider = lookupProvider(providerId);
  if (!provider) {
    return `The schedule provider "${providerId}" is not installed.`;
  }
  if (provider.kind === "builtin") {
    if (externalScheduleId) {
      return "A Checkstack schedule has no external schedule id.";
    }
    return null;
  }
  if (!provider.mirrorsSchedules) {
    return `The schedule provider "${providerId}" does not serve schedules a Checkstack schedule can mirror.`;
  }
  if (!externalScheduleId) {
    return `Pick the schedule in ${providerId} this one mirrors.`;
  }
  if (layers && layers.length > 0) {
    return `The rotation of a ${providerId} schedule is managed there; it has no layers here.`;
  }
  return null;
}

/**
 * What stops an edit that moves a schedule to another provider: it may only
 * move between external providers, and then names the new connection and the
 * new schedule (the old ones belong to the old provider).
 */
export function providerChangeIssue({
  currentProviderId,
  requestedProviderId,
  providerConfigRef,
  externalScheduleId,
  lookupProvider,
}: {
  currentProviderId: string;
  requestedProviderId: string | undefined;
  providerConfigRef: string | null | undefined;
  externalScheduleId: string | null | undefined;
  lookupProvider: ProviderLookup;
}): string | null {
  if (
    requestedProviderId === undefined ||
    requestedProviderId === currentProviderId
  ) {
    return null;
  }
  if (
    lookupProvider(currentProviderId)?.kind === "builtin" ||
    lookupProvider(requestedProviderId)?.kind === "builtin"
  ) {
    return "A schedule cannot switch between built in Checkstack and mirrored from another tool. Create a new schedule instead.";
  }
  if (!providerConfigRef || !externalScheduleId) {
    return "Moving to another provider needs its connection and the schedule to mirror.";
  }
  return null;
}

/** Every user id the layers name, each once. */
export function participantIdsOf({
  layers,
}: {
  layers: readonly LayerInput[];
}): string[] {
  return [...new Set(layers.flatMap((layer) => layer.participants))];
}

/** A participant listed twice in one layer would get two turns; refuse it. */
export function duplicateParticipantIssue({
  layers,
}: {
  layers: readonly LayerInput[];
}): string | null {
  for (const layer of layers) {
    if (new Set(layer.participants).size !== layer.participants.length) {
      return `Layer "${layer.name}" lists the same person twice.`;
    }
  }
  return null;
}

/** The distinct targets of each kind a policy's levels name. */
export function policyTargetsOf({
  levels,
}: {
  levels: readonly EscalationLevelInput[];
}): { scheduleIds: string[]; userIds: string[]; teamIds: string[] } {
  const pick = (kind: "schedule" | "user" | "team"): string[] => [
    ...new Set(
      levels.flatMap((level) =>
        level.targets.filter((t) => t.kind === kind).map((t) => t.id),
      ),
    ),
  ];
  return {
    scheduleIds: pick("schedule"),
    userIds: pick("user"),
    teamIds: pick("team"),
  };
}
