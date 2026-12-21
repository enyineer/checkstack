import type { CallFlowSummary } from "@checkstack/voice-common";

/** Who can use a flow: everyone, or the named team (a team the caller cannot see stays "A team"). */
export const flowScopeLabel = ({
  flow,
  teamNames,
}: {
  flow: CallFlowSummary;
  teamNames: ReadonlyMap<string, string>;
}): string =>
  flow.scope.kind === "global"
    ? "Everyone"
    : `Team: ${teamNames.get(flow.scope.teamId) ?? "A team"}`;

/** The default badge: which audience the flow is the default of. */
export const flowDefaultLabel = ({
  flow,
  teamNames,
}: {
  flow: CallFlowSummary;
  teamNames: ReadonlyMap<string, string>;
}): string =>
  flow.scope.kind === "global"
    ? "Default for everyone"
    : `Default for ${teamNames.get(flow.scope.teamId) ?? "a team"}`;

