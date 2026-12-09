import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Badge,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi, type RoleDto } from "@checkstack/auth-common";
import { useCapabilityCatalog } from "../../hooks/useCapabilityCatalog";
import { ExplainAccessDialog } from "../ExplainAccessLink";
import {
  groupGrantsByType,
  summarizeUserAccess,
  teamRoleLabel,
  userTeamsState,
} from "./user-access.logic";
import { grantName } from "../../lib/grant-label.logic";
import { CapabilityPicker } from "./CapabilityPicker";

export interface AccessSheetUser {
  id: string;
  name?: string;
  email: string;
  roles: string[];
}

export interface UserAccessSheetProps {
  user: AccessSheetUser | undefined;
  roles: RoleDto[];
  /** `auth.roles.read`: needed for the capability list and the explanation. */
  canReadRoles: boolean;
  /** `auth.teams.read`: needed to list the user's teams. */
  canReadTeams: boolean;
  onClose: () => void;
}

/**
 * "What can this person do?": the user's roles, their teams with the team's
 * role on each system, the capabilities they hold grouped by feature (and
 * which role gives each), and an Explain box that asks `auth.explainAccess`
 * about one capability.
 */
export const UserAccessSheet: React.FC<UserAccessSheetProps> = ({
  user,
  roles,
  canReadRoles,
  canReadTeams,
  onClose,
}) => (
  <Sheet open={user !== undefined} onOpenChange={(open) => !open && onClose()}>
    <SheetContent size="lg" className="overflow-y-auto">
      {user && (
        <UserAccessBody
          user={user}
          roles={roles}
          canReadRoles={canReadRoles}
          canReadTeams={canReadTeams}
        />
      )}
    </SheetContent>
  </Sheet>
);

const UserAccessBody: React.FC<Omit<UserAccessSheetProps, "user" | "onClose"> & {
  user: AccessSheetUser;
}> = ({ user, roles, canReadRoles, canReadTeams }) => {
  const { data: catalog } = useCapabilityCatalog({ enabled: canReadRoles });
  const summary = useMemo(
    () =>
      catalog
        ? summarizeUserAccess({ roleIds: user.roles, roles, catalog })
        : undefined,
    [catalog, user.roles, roles],
  );
  const roleName = (id: string) => roles.find((r) => r.id === id)?.name ?? id;
  const [explainCapability, setExplainCapability] = useState("");
  const [explainOpen, setExplainOpen] = useState(false);

  return (
    <>
      <SheetHeader>
        <SheetTitle>{user.name || user.email}</SheetTitle>
        <SheetDescription>
          What can this person do? {user.email}
        </SheetDescription>
      </SheetHeader>
      <div className="flex flex-col gap-6 p-6">
        <section aria-label="Roles">
          <h3 className="mb-2 text-sm font-semibold text-foreground">Roles</h3>
          {user.roles.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No roles. This person can only use what guests can, plus access
              their teams give them.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {user.roles.map((id) => (
                <Badge key={id} variant="outline">
                  {roleName(id)}
                </Badge>
              ))}
            </div>
          )}
        </section>

        {canReadTeams && <UserTeamsSection userId={user.id} />}

        <section aria-label="Capabilities">
          <h3 className="mb-2 text-sm font-semibold text-foreground">
            What the roles allow
          </h3>
          {canReadRoles ? summary ? summary.groups.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No capabilities from roles.
            </p>
          ) : (
            <>
              <p className="mb-3 text-xs text-muted-foreground">
                {summary.everything
                  ? "Everything: the Admin role holds every capability."
                  : `${summary.totalCapabilities} capabilities across ${summary.groups.length} features.`}
              </p>
              <ul className="flex flex-col gap-3">
                {summary.groups.map((group) => (
                  <li
                    key={group.pluginId}
                    className="rounded-[var(--d-card-r)] border border-border bg-card p-3"
                  >
                    <p className="text-sm font-semibold text-foreground">
                      {group.title}
                    </p>
                    <ul className="mt-1 flex flex-col gap-1">
                      {group.capabilities.map((capability) => (
                        <li
                          key={capability.id}
                          className="flex flex-wrap items-baseline justify-between gap-2 text-sm"
                        >
                          <span className="text-foreground">
                            {capability.title}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            via {capability.viaRoles.join(", ")}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Loading...</p>
          ) : (
            <p className="text-sm text-muted-foreground">
              You need permission to read roles to see capabilities.
            </p>
          )}
        </section>

        {canReadRoles && catalog && (
          <section aria-label="Explain">
            <h3 className="mb-2 text-sm font-semibold text-foreground">
              Explain
            </h3>
            <p className="mb-2 text-xs text-muted-foreground">
              Pick a capability to see why this person has it or does not, and
              the cheapest way to change that.
            </p>
            <CapabilityPicker
              catalog={catalog}
              value={explainCapability}
              onChange={(capabilityId) => {
                setExplainCapability(capabilityId);
                setExplainOpen(capabilityId !== "");
              }}
            />
            {explainCapability !== "" && (
              <ExplainAccessDialog
                open={explainOpen}
                onOpenChange={(next) => {
                  setExplainOpen(next);
                  if (!next) setExplainCapability("");
                }}
                input={{
                  principal: { type: "user", id: user.id },
                  target: { capabilityId: explainCapability },
                }}
                subject={
                  catalog.groups
                    .flatMap((g) => g.capabilities)
                    .find((c) => c.id === explainCapability)?.title
                }
              />
            )}
          </section>
        )}
      </div>
    </>
  );
};

/** The user's teams and each team's role on its resources. */
const UserTeamsSection: React.FC<{ userId: string }> = ({ userId }) => {
  const authClient = usePluginClient(AuthApi);
  const { data: teams, isLoading } = authClient.getTeams.useQuery({});
  // Each row learns whether the user belongs to its team and reports it here, so
  // the section can say "Not in any team" instead of an empty heading.
  const [membership, setMembership] = useState<Record<string, boolean>>({});
  const report = useCallback(
    ({ teamId, isMember }: { teamId: string; isMember: boolean }) =>
      setMembership((previous) =>
        previous[teamId] === isMember
          ? previous
          : { ...previous, [teamId]: isMember },
      ),
    [],
  );
  const teamIds = (teams ?? []).map((team) => team.id);
  const state = isLoading
    ? "loading"
    : userTeamsState({ teamIds, membership });
  return (
    <section aria-label="Teams">
      <h3 className="mb-2 text-sm font-semibold text-foreground">Teams</h3>
      {state === "loading" && (
        <p className="text-sm text-muted-foreground">Loading...</p>
      )}
      {state === "empty" && (
        <p className="text-sm text-muted-foreground">Not in any team.</p>
      )}
      {/* Rows stay mounted while loading: they are what resolves membership. */}
      <ul className={state === "list" ? "flex flex-col gap-2" : "hidden"}>
        {(teams ?? []).map((team) => (
          <UserTeamRow
            key={team.id}
            teamId={team.id}
            userId={userId}
            onMembership={report}
          />
        ))}
      </ul>
    </section>
  );
};

/** One team: rendered only when the user is a member or manager of it. */
const UserTeamRow: React.FC<{
  teamId: string;
  userId: string;
  onMembership: (args: { teamId: string; isMember: boolean }) => void;
}> = ({ teamId, userId, onMembership }) => {
  const authClient = usePluginClient(AuthApi);
  const { data: team } = authClient.getTeam.useQuery({ teamId });
  const member = team?.members.some((m) => m.id === userId) ?? false;
  const manager = team?.managers.some((m) => m.id === userId) ?? false;
  useEffect(() => {
    if (team) onMembership({ teamId, isMember: member || manager });
  }, [team, teamId, member, manager, onMembership]);
  const { data: relations } = authClient.listSubjectRelations.useQuery(
    { teamId },
    { enabled: member || manager },
  );
  if (!team || (!member && !manager)) return null;
  const groups = groupGrantsByType({ grants: relations?.grants ?? [] });
  return (
    <li className="rounded-[var(--d-card-r)] border border-border bg-card p-3">
      <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
        {team.name}
        {manager && <Badge variant="outline">Team manager</Badge>}
      </p>
      {groups.length === 0 ? (
        <p className="mt-1 text-xs text-muted-foreground">
          The team has no role on any resource yet.
        </p>
      ) : (
        <div className="mt-1 flex flex-col gap-1">
          {groups.map((group) => (
            <GrantGroupRows
              key={group.objectType}
              resourceType={group.objectType}
              grants={group.grants}
            />
          ))}
        </div>
      )}
    </li>
  );
};

const GrantGroupRows: React.FC<{
  resourceType: string;
  grants: { objectId: string; relation: string }[];
}> = ({ resourceType, grants }) => {
  const authClient = usePluginClient(AuthApi);
  const { data } = authClient.resolveResourceNames.useQuery({
    resourceType,
    resourceIds: grants.map((g) => g.objectId),
  });
  const { data: kinds } = authClient.getResourceKinds.useQuery({});
  const kind = kinds?.kinds.find((k) => k.resourceType === resourceType);
  const typeLabel = kind?.label ?? "Resource";
  const names = data?.names ?? {};
  const missing = new Set(data?.missing);
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground">
        {kind ? (kind.labelPlural ?? `${kind.label}s`) : "Other resources"}
      </p>
      <ul>
        {grants.map((grant) => (
          <li
            key={grant.objectId}
            className="flex items-center justify-between gap-2 text-sm"
          >
            <span className="truncate text-foreground">
              {
                grantName({
                  objectId: grant.objectId,
                  names,
                  missing,
                  loaded: data !== undefined,
                  typeLabel,
                }).text
              }
            </span>
            <span className="text-xs text-muted-foreground">
              {teamRoleLabel({ relation: grant.relation })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
};
