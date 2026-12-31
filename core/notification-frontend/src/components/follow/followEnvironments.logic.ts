import type { FollowSetting, FollowState } from "@checkstack/notification-common";

/** An environment the follow dialog can offer. */
export interface FollowEnvironmentOption {
  id: string;
  label: string;
}

/** The environment part of a setting, as the dialog shows it. */
export interface EnvironmentChoice {
  /** null = all environments. */
  environmentIds: string[] | null;
  includeUnscoped: boolean;
}

export function environmentChoiceOf({ direct }: { direct: FollowSetting | null }): EnvironmentChoice {
  return {
    environmentIds: direct?.environmentIds ?? null,
    includeUnscoped: direct?.includeUnscoped ?? true,
  };
}

/**
 * The setting to store after an environment change. Narrowing to no
 * environment at all is not a setting (the dialog keeps the last one), so an
 * empty list falls back to all environments.
 */
export function withEnvironments({
  direct,
  choice,
}: {
  direct: FollowSetting;
  choice: EnvironmentChoice;
}): FollowSetting {
  const ids = choice.environmentIds;
  if (ids === null || ids.length === 0) {
    return { ...direct, environmentIds: null, includeUnscoped: true };
  }
  return { ...direct, environmentIds: [...new Set(ids)], includeUnscoped: choice.includeUnscoped };
}

/** Toggle one environment in an "Only" choice. */
export function toggleEnvironment({
  choice,
  environmentId,
  on,
}: {
  choice: EnvironmentChoice;
  environmentId: string;
  on: boolean;
}): EnvironmentChoice {
  const current = choice.environmentIds ?? [];
  const next = on
    ? [...new Set([...current, environmentId])]
    : current.filter((id) => id !== environmentId);
  return { ...choice, environmentIds: next };
}

/**
 * "Staging still reaches you through: Everything" for every environment the
 * user's own setting leaves out but a broader follow still covers, so nobody
 * wonders why staging alerts arrive. Uses the per-environment answer of
 * `getFollowStates` (their own setting ignored).
 */
export function stillReachesLines({
  choice,
  environments,
  inherited,
}: {
  choice: EnvironmentChoice;
  environments: readonly FollowEnvironmentOption[];
  inherited: FollowState["inheritedByEnvironment"];
}): string[] {
  if (choice.environmentIds === null || !inherited) return [];
  const selected = new Set(choice.environmentIds);
  const lines: string[] = [];
  const describe = (environmentId: string | null, name: string) => {
    const entry = inherited.find((e) => e.environmentId === environmentId);
    const vias = [
      ...new Set(
        (entry?.alertTypes ?? [])
          .filter((t) => t.state === "following" && t.via)
          .map((t) => t.via?.label ?? ""),
      ),
    ].filter((label) => label.length > 0);
    if (vias.length > 0) lines.push(`${name} still reaches you through: ${vias.join(", ")}`);
  };
  for (const environment of environments) {
    if (!selected.has(environment.id)) describe(environment.id, environment.label);
  }
  if (!choice.includeUnscoped) describe(null, "Problems not tied to an environment");
  return lines;
}
