import { loadErrorText } from "@checkstack/common";
import React from "react";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
  LoadingSpinner,
  FormError,
  Subheading,
  Button,
} from "@checkstack/ui";
import { Globe, Lock, Users2, ChevronDown, GitBranch } from "lucide-react";
import {
  useApi,
  usePluginClient,
  accessApiRef,
} from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import { deriveTeamAccessSummary } from "../lib/deriveTeamAccessSummary";
import { roleCan } from "../lib/team-roles.logic";
import { useAccessTrail } from "../hooks/useAccessTrail";
import {
  buildInheritedLines,
  inheritanceRuleText,
  isPrivateThroughParents,
  type InheritedFrom,
} from "../lib/inherited-access.logic";

export interface ResourceManagedByProps {
  /** Qualified resource type, e.g. "catalog.system". */
  resourceType: string;
  resourceId: string;
  /**
   * Set for an object that follows its systems (incident, check, SLO, stream,
   * dashboard, status page): the badge then also shows the access it inherits,
   * as "via System X (Team Y, Responder)", next to its own direct grants.
   */
  inheritedFrom?: InheritedFrom;
}

interface TeamAccess {
  teamId: string;
  teamName: string;
  canRead: boolean;
  canManage: boolean;
}

/**
 * Lists a team's members by name. One `getTeam` query per instance (so the
 * parent can render one per managing team without a hooks-in-loop violation).
 */
const TeamMemberList: React.FC<{ teamId: string; teamName: string }> = ({
  teamId,
  teamName,
}) => {
  const authClient = usePluginClient(AuthApi);
  const team = authClient.getTeam.useGatedQuery({ teamId });

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1.5 text-xs font-medium">
        <Users2 className="h-3 w-3 text-muted-foreground" />
        {teamName}
      </div>
      {team.state === "error" ? (
        <FormError className="pl-4 text-xs">{loadErrorText({ thing: "the members" })}</FormError>
      ) : team.state === "denied" ? (
        <p className="pl-4 text-xs italic text-muted-foreground">
          You can&apos;t see this team&apos;s members.
        </p>
      ) : team.state === "ready" ? !team.data || team.data.members.length === 0 ? (
        <p className="pl-4 text-xs italic text-muted-foreground">
          No members.
        </p>
      ) : (
        <ul className="space-y-0.5 pl-4">
          {(team.data?.members ?? []).map((m) => (
            <li key={m.id} className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
              <span className="text-foreground">{m.name}</span> {m.email}
            </li>
          ))}
        </ul>
      ) : (
        <div className="pl-4 text-xs text-muted-foreground">
          <LoadingSpinner />
        </div>
      )}
    </div>
  );
};

/**
 * Read-only "who can change this" indicator for a resource detail page. Shows
 * which team(s) manage the resource (or that it is private), the access it
 * INHERITS from the systems it is attached to ("via System X (Team Y,
 * Responder)"), and expands to the actual people by name so a viewer knows who
 * to ask. Renders NOTHING when the resource is not team-scoped (the common
 * case, avoids noise), for an anonymous viewer, or on load (a passive viewer
 * takes no action). Reuses `deriveTeamAccessSummary` so its semantics match the
 * edit-mode "Who can manage this" editor exactly.
 *
 * The grants it can show are the ones the backend lets the viewer see: those of
 * teams they belong to, or all of them with `auth.teams.read`.
 */
/**
 * The procedures {@link ResourceManagedBy} reads. A slot filler that renders it
 * spreads this into its `optionalReads` (the managed-by line is an overlay).
 */
export const resourceManagedByReads = [
  AuthApi.contract.listObjectRelations,
  AuthApi.contract.listObjectRelationsBulk,
  AuthApi.contract.resolveResourceNames,
  AuthApi.contract.getTeam,
] as const;

export const ResourceManagedBy: React.FC<ResourceManagedByProps> = ({
  resourceType,
  resourceId,
  inheritedFrom,
}) => {
  const accessApi = useApi(accessApiRef);
  const { isAuthenticated } = accessApi.useIsAuthenticated();

  const trail = useAccessTrail({
    objectType: resourceType,
    objectId: resourceId,
    inheritedFrom,
    enabled: isAuthenticated,
  });

  if (!isAuthenticated) return null;
  // On a fetch error, say so rather than rendering nothing - otherwise a private
  // resource would silently look unscoped/open to the viewer.
  if (trail.error) {
    return (
      <p className="text-xs text-muted-foreground">Access info unavailable.</p>
    );
  }
  // Still loading (or no data yet): render nothing (avoids a flash).
  if (trail.isPublic === undefined) return null;

  // Any relation grants read; Editor and Owner also manage.
  const typedAccess: TeamAccess[] = trail.direct.map((t) => ({
    teamId: t.teamId,
    teamName: t.teamName,
    canRead: true,
    canManage: roleCan({ role: t.relation, action: "manage" }),
  }));
  const teamOnly = !trail.isPublic;
  const summary = deriveTeamAccessSummary({
    accessList: typedAccess,
    teamOnly,
  });

  const inheritedLines = inheritedFrom
    ? buildInheritedLines({
        parents: trail.parents,
        parentRelations: trail.parentRelations,
        directTeamIds: typedAccess.map((a) => a.teamId),
        parentLabel: inheritedFrom.parentLabel,
      })
    : [];
  const privateViaParents = inheritedFrom
    ? isPrivateThroughParents({
        parents: trail.parents,
        parentRelations: trail.parentRelations,
      })
    : false;

  const hasDirect = summary.kind === "managed" || summary.kind === "private";
  // Only render when there is something meaningful to say.
  if (!hasDirect && inheritedLines.length === 0 && !privateViaParents) {
    return null;
  }

  const isPrivate = summary.kind === "private";
  // The teams whose people actually govern this resource: for a private
  // resource, anyone with a grant; otherwise the managers.
  const relevantTeams = hasDirect
    ? typedAccess.filter((a) =>
        isPrivate ? a.canRead || a.canManage : a.canManage,
      )
    : [];
  const teamNames = relevantTeams.map((t) => t.teamName);
  const Icon = isPrivate ? Lock : Globe;
  const label = isPrivate
    ? `Private to ${teamNames.join(", ")}`
    : `Managed by ${teamNames.join(", ")}`;
  // Always-visible explanation (the old hover-only Tooltip was inaccessible to
  // keyboard + touch users on what is the viewer's main "who do I ask?" cue).
  const explanation = isPrivate
    ? "Only these teams can view or change this."
    : "Anyone with read access can view this. These teams can change it.";

  // The people to ask: the direct managers plus every team that reaches this
  // through a system.
  const peopleTeams = [
    ...relevantTeams.map((t) => ({ teamId: t.teamId, teamName: t.teamName })),
    ...inheritedLines
      .filter((l) => roleCan({ role: l.role, action: "operate" }))
      .map((l) => ({ teamId: l.teamId, teamName: l.teamName })),
  ].filter((t, i, all) => all.findIndex((o) => o.teamId === t.teamId) === i);

  return (
    <div className="mt-3">
      <Subheading variant="label" className="mb-1">
        Who can manage this
      </Subheading>
      {hasDirect && (
        <>
          <div className="flex items-center gap-1.5 text-sm text-foreground">
            <Icon aria-hidden className="h-3.5 w-3.5 text-muted-foreground" />
            <span>{label}</span>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">{explanation}</p>
        </>
      )}
      {inheritedLines.length > 0 && (
        <ul
          className="mt-1 space-y-0.5"
          aria-label="Access inherited from systems"
        >
          {inheritedLines.map((line) => (
            <li
              key={`${line.parentId}:${line.teamId}`}
              className="flex items-center gap-1.5 text-sm text-foreground"
            >
              <GitBranch
                aria-hidden
                className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
              />
              <span>{line.text}</span>
            </li>
          ))}
        </ul>
      )}
      {inheritedFrom && (inheritedLines.length > 0 || privateViaParents) && (
        <p className="mt-0.5 text-xs text-muted-foreground">
          {privateViaParents
            ? "Private: every system it is attached to is private, so only those teams can see it. "
            : ""}
          {inheritanceRuleText({
            kind: inheritedFrom.kind,
            parentCount: inheritedFrom.parentIds.length,
            parentLabel: (inheritedFrom.parentLabel ?? "System").toLowerCase(),
          })}
        </p>
      )}
      {peopleTeams.length > 0 && (
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="link"
              size="inline"
              className="mt-1 gap-0.5 text-xs text-muted-foreground"
              aria-label="Show who can act on this, by name"
            >
              Show people
              <ChevronDown className="h-3 w-3" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 space-y-2">
            <p className="text-xs font-medium">
              {isPrivate ? "People with access" : "People who can act on this"}
            </p>
            {peopleTeams.map((t) => (
              <TeamMemberList
                key={t.teamId}
                teamId={t.teamId}
                teamName={t.teamName}
              />
            ))}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
};
