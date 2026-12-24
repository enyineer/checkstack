import { resolveRoute, statusKindOrUndefined } from "@checkstack/common";
import type { SystemSignal, SystemSignalsMap } from "@checkstack/triage-common";
import { dependencyAccess } from "./access";
import { dependencyRoutes } from "./routes";
import type { DependencyWarning, DerivedState } from "./schemas";
import { dependencyStateToKind } from "./status-kind";

/**
 * Stable source id for dependency system signals. Surfaced as `source` on each
 * emitted signal and used as the contributor id by the backend aggregator.
 */
export const DEPENDENCY_SIGNAL_SOURCE_ID = "dependency";

/**
 * Maps a derived dependency warning state to a {@link SystemSignal} tone.
 */
const stateToTone: Record<DerivedState, SystemSignal["tone"]> = {
  down: "error",
  degraded: "warn",
  info: "info",
};

/**
 * Maps a derived dependency warning state to a {@link SystemSignal} label.
 */
const stateToLabel: Record<DerivedState, string> = {
  down: "Dependency down",
  degraded: "Dependency degraded",
  info: "Dependency info",
};

/**
 * Pure deriver shared by the dependency frontend signals filler and the backend
 * `system.issues` contributor. Turns computed dependency warnings (keyed by
 * systemId) into a {@link SystemSignalsMap}, emitting one signal per system that
 * has a warning. Systems without a warning are absent from the result.
 *
 * The output is byte-for-byte identical between frontend and backend so both
 * surfaces agree on source/tone/label/detail/href/accessRule/iconName.
 */
export function deriveDependencySignals({
  warnings,
}: {
  warnings: Record<string, DependencyWarning>;
}): SystemSignalsMap {
  const result: SystemSignalsMap = {};

  for (const [systemId, warning] of Object.entries(warnings)) {
    if (!warning) continue;

    const upstreamCount = warning.affectedUpstreams.length;
    const signal: SystemSignal = {
      source: DEPENDENCY_SIGNAL_SOURCE_ID,
      tone: stateToTone[warning.derivedState],
      status: statusKindOrUndefined(
        dependencyStateToKind({ state: warning.derivedState }),
      ),
      label: stateToLabel[warning.derivedState],
      detail:
        upstreamCount > 0
          ? `${upstreamCount} ${upstreamCount === 1 ? "dependency has" : "dependencies have"} a problem`
          : undefined,
      href: resolveRoute(dependencyRoutes.routes.map),
      // The map needs the same rule as the warning (dependency.read), so the
      // link is shown to everyone who can see the warning.
      accessRule: dependencyAccess.dependency.read,
      iconName: "GitBranch",
    };
    result[systemId] = [signal];
  }

  return result;
}
