import React, { useMemo } from "react";
import { Link } from "react-router";
import { Users2 } from "lucide-react";
import {
  ExtensionSlot,
  readyData,
  usePluginClient,
} from "@checkstack/frontend-api";
import { AuthApi, authRoutes } from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import {
  Badge,
  LoadingSpinner,
  QueryBoundary,
  SettingsSection,
} from "@checkstack/ui";
import {
  buildYourTeams,
  memberOnlyTeams,
  yourTeamRoleLabel,
  type YourTeam,
} from "./your-teams.logic";
import { TeamDetailSectionsSlot } from "@checkstack/auth-common";

/**
 * Read-only list of the teams a person belongs to and their role in each.
 * Presentational: renders from plain data (see the Storybook story).
 */
export const YourTeamsList: React.FC<{
  teams: readonly YourTeam[];
  /** Managers get a link to the page where they change their teams. */
  canManageTeams?: boolean;
}> = ({ teams, canManageTeams = false }) => {
  if (teams.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        You are not in any team yet. An administrator adds people to teams.
      </p>
    );
  }
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-border rounded-md border border-border bg-card">
        {teams.map((team) => (
          <li
            key={team.id}
            className="flex items-center justify-between gap-3 px-3 py-2"
          >
            <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-foreground">
              <Users2
                className="h-4 w-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
              <span className="truncate">{team.name}</span>
            </span>
            <Badge variant={team.role === "manager" ? "default" : "outline"}>
              {yourTeamRoleLabel({ role: team.role })}
            </Badge>
          </li>
        ))}
      </ul>
      {canManageTeams && (
        <p className="text-sm text-muted-foreground">
          You manage at least one of these teams.{" "}
          <Link
            className="text-link underline underline-offset-2"
            to={resolveRoute(authRoutes.routes.settings)}
          >
            Open Teams and access
          </Link>{" "}
          to change members.
        </p>
      )}
    </div>
  );
};

/** Profile section: "Your teams" from `auth.getMyTeams` (read-only). */
export const YourTeamsCard: React.FC = () => {
  const authClient = usePluginClient(AuthApi);
  const read = authClient.getMyTeams.useGatedQuery({});
  const data = readyData(read);
  const teams = useMemo(
    () =>
      buildYourTeams({
        teams: data?.teams ?? [],
        managedTeams: data?.managedTeams ?? [],
      }),
    [data],
  );
  return (
    <SettingsSection
      id="teams"
      title="Your teams"
      description="The teams you belong to and your role in each."
    >
      {/* "You are not in any team yet" only for a READY empty read. */}
      <QueryBoundary
        query={read}
        resource="your teams"
        loading={
          <div className="flex justify-center py-4">
            <LoadingSpinner />
          </div>
        }
      >
        {() => (
          <YourTeamsList
            teams={teams}
            canManageTeams={teams.some((team) => team.role === "manager")}
          />
        )}
      </QueryBoundary>
      {/* A plain member cannot open the team's page, so the sections other
          plugins add to it (the team's channels and follows) are shown here,
          read-only; each gates itself and renders nothing it may not show. */}
      {memberOnlyTeams({ teams }).map((team) => (
        <div key={team.id} className="mt-4 space-y-4" data-testid={`your-team-sections-${team.id}`}>
          <ExtensionSlot
            slot={TeamDetailSectionsSlot}
            context={{ teamId: team.id, teamName: team.name, canManageThisTeam: false }}
          />
        </div>
      ))}
    </SettingsSection>
  );
};
