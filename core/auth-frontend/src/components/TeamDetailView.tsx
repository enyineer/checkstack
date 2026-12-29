import React, { useMemo } from "react";
import {
  Button,
  Spinner,
  QueryErrorState,
  RefreshFailedNotice,
  SettingsSection,
} from "@checkstack/ui";
import { ArrowLeft } from "lucide-react";
import {
  isObjectMissing,
  ExtensionSlot,
  readyData,
  usePluginClient,
} from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import {
  buildCoverageItems,
  buildSystemRows,
  splitTeamGrants,
} from "../lib/team-page.logic";
import { TeamApplicationsSection } from "./TeamApplicationsSection";
import { TeamCoverageSection } from "./TeamCoverageSection";
import { TeamCreateGrantsEditor } from "./TeamCreateGrantsEditor";
import { TeamMembersSection } from "./TeamMembersSection";
import { TeamResourceGrantsEditor } from "./TeamResourceGrantsEditor";
import { TeamSystemsSection } from "./TeamSystemsSection";
import { TeamDetailSectionsSlot } from "@checkstack/auth-common";

export interface TeamDetailViewProps {
  teamId: string;
  /** Whether the caller may change platform-wide team settings (global admin). */
  canManageTeams: boolean;
  /** Whether the caller manages THIS team (rename, add and remove people). */
  isManagerOfTeam: boolean;
  /** The caller belongs to this team. */
  callerInTeam: boolean;
  onBack: () => void;
}

/**
 * One team's page, led by what it owns: the systems it looks after with its
 * role on each (Viewer, Responder, Editor, Owner), then what it also covers
 * through them, then its members, managers and applications, then the other things it can
 * change, then what its members may create.
 */
export const TeamDetailView: React.FC<TeamDetailViewProps> = ({
  teamId,
  canManageTeams,
  isManagerOfTeam,
  callerInTeam,
  onBack,
}) => {
  const authClient = usePluginClient(AuthApi);

  const team = authClient.getTeam.useGatedQuery({ teamId }, { keepOnError: true });
  const grants = authClient.listSubjectRelations.useGatedQuery({ teamId });
  const coverage = authClient.getTeamCoverage.useGatedQuery({ teamId });
  const kinds = authClient.getResourceKinds.useGatedQuery({});
  // Ready data only; the failed states are rendered below (a failed grants
  // read is never "this team looks after no systems").
  const coverageData = readyData(coverage);
  const grantsData = readyData(grants);
  const kindsData = readyData(kinds);

  const parentTypes = useMemo(
    () => coverageData?.parentTypes ?? [],
    [coverageData],
  );
  const split = useMemo(
    () => splitTeamGrants({ grants: grantsData?.grants ?? [], parentTypes }),
    [grantsData, parentTypes],
  );
  const systemType = parentTypes[0];
  const systemIds = useMemo(
    () => split.parents.map((g) => g.objectId),
    [split.parents],
  );
  // Names only label the rows (a neutral fallback: the ids).
  const namesData = readyData(
    authClient.resolveResourceNames.useGatedQuery(
      { resourceType: systemType ?? "", resourceIds: systemIds },
      { enabled: !!systemType && systemIds.length > 0 },
    ),
  );
  const kindByType = useMemo(
    () => new Map((kindsData?.kinds ?? []).map((k) => [k.resourceType, k])),
    [kindsData],
  );
  const systems = useMemo(
    () =>
      buildSystemRows({
        grants: split.parents,
        names: namesData?.names ?? {},
        missing: namesData?.missing ?? [],
        loaded: namesData !== undefined || systemIds.length === 0,
        typeLabel: (systemType && kindByType.get(systemType)?.label) || "System",
      }),
    [split.parents, namesData, systemIds.length, systemType, kindByType],
  );
  const coverageItems = useMemo(
    () =>
      buildCoverageItems({
        covers: coverageData?.covers ?? [],
        kindOf: (t) => kindByType.get(t),
      }),
    [coverageData, kindByType],
  );

  const detail = readyData(team);
  const canManageThisTeam = canManageTeams || isManagerOfTeam;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="mr-1.5 h-4 w-4" />
          All teams
        </Button>
        <div className="min-w-0">
          <h2 className="truncate text-xl font-semibold tracking-tight text-foreground">
            {detail?.name ?? "Team"}
          </h2>
          {detail?.description && (
            <p className="text-sm text-muted-foreground">{detail.description}</p>
          )}
        </div>
      </div>

      {team.state === "loading" ? (
        <Spinner label="Loading the team..." />
      ) : isObjectMissing(team) ? (
        // The same words for a team that is gone and one the caller may not see.
        <p className="text-muted-foreground">
          This team was not found, or you do not have access to it.
        </p>
      ) : team.state === "error" ? (
        <QueryErrorState
          error={team.error}
          onRetry={() => void team.refetch()}
          resource="the team"
        />
      ) : detail ? (
        <>
          <RefreshFailedNotice read={team} resource="the team" />
          {coverage.state === "error" || grants.state === "error" ? (
            <QueryErrorState
              error={
                coverage.state === "error"
                  ? coverage.error
                  : grants.state === "error"
                    ? grants.error
                    : undefined
              }
              onRetry={() => {
                void coverage.refetch();
                void grants.refetch();
              }}
              resource="the team's systems"
            />
          ) : systemType && grants.state === "ready" ? (
            <TeamSystemsSection
              teamId={teamId}
              teamName={detail.name}
              memberCount={detail.members.length}
              parentType={systemType}
              systems={systems}
              callerInTeam={callerInTeam}
            />
          ) : (
            (coverage.state === "loading" || grants.state === "loading") && (
              <Spinner label="Loading the team's systems..." />
            )
          )}

          {systemType && (
            <TeamCoverageSection
              loading={coverage.state === "loading"}
              failure={
                coverage.state === "error"
                  ? { error: coverage.error, retry: () => void coverage.refetch() }
                  : undefined
              }
              items={coverageItems}
            />
          )}

          <TeamMembersSection
            teamId={teamId}
            teamName={detail.name}
            members={detail.members}
            managers={detail.managers}
            canManageThisTeam={canManageThisTeam}
          />

          <TeamApplicationsSection
            teamId={teamId}
            teamName={detail.name}
            applications={detail.applications}
            canManageThisTeam={canManageThisTeam}
          />

          <ExtensionSlot
            slot={TeamDetailSectionsSlot}
            context={{ teamId, teamName: detail.name, canManageThisTeam }}
          />

          <SettingsSection id="beyond-its-systems" title="Beyond its systems">
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Most teams only need the systems above.
              </p>
              <TeamResourceGrantsEditor
                teamId={teamId}
                teamName={detail.name}
                memberCount={detail.members.length}
                canManage={canManageTeams}
                excludeTypes={parentTypes}
              />
              <TeamCreateGrantsEditor teamId={teamId} canManage={canManageTeams} />
            </div>
          </SettingsSection>
        </>
      ) : null}
    </div>
  );
};
