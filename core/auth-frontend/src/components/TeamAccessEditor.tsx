import React, { useState } from "react";
import {
  Card,
  CardHeader,
  CardHeaderRow,
  CardTitle,
  CardContent,
  Button,
  Badge,
  FormError,
  QueryErrorState,
  Spinner,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Toggle,
  useConfirm,
  Panel,
  DeleteIconButton,
  standaloneLinkClass,
  cn,
} from "@checkstack/ui";
import {
  Plus,
  Users2,
  Shield,
  Lock,
  GitBranch,
  ChevronRight,
} from "lucide-react";
import { Link } from "react-router";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { AuthApi, authAccess, authRoutes } from "@checkstack/auth-common";
import { userFacingErrorText, resolveRoute, doneText, CHANGES_SAVED } from "@checkstack/common";
import type { TeamRole } from "@checkstack/common";
import { deriveTeamAccessSummary } from "../lib/deriveTeamAccessSummary";
import { isSelfRevokingChange } from "../lib/selfLockout";
import { roleCan, teamRoleLabel } from "../lib/team-roles.logic";
import { removeAccessEffect, roleChangeEffect } from "../lib/access-questions.logic";
import {
  attachedThingsRuleText,
  buildInheritedLines,
  inheritedSummaries,
  type InheritedFrom,
} from "../lib/inherited-access.logic";
import { useAccessTrail } from "../hooks/useAccessTrail";
import { describeMissingAccess } from "../lib/missing-access.logic";
import { ExplainAccessLink } from "./ExplainAccessLink";
import { TeamRolePicker } from "./TeamRolePicker";

interface TeamAccess {
  teamId: string;
  teamName: string;
  role: string;
  canRead: boolean;
  canManage: boolean;
  canShare: boolean;
}

interface Team {
  id: string;
  name: string;
  description?: string | null;
  memberCount: number;
  isManager: boolean;
}

export interface TeamAccessEditorProps {
  /** Resource type identifier (e.g., "catalog.system", "healthcheck.healthcheck") */
  resourceType: string;
  /** Resource ID */
  resourceId: string;
  /** Whether the editor is expanded/visible */
  expanded?: boolean;
  /** Compact mode for inline display */
  compact?: boolean;
  /**
   * Render only the content, with no frame, title or collapse button, for a
   * host that already provides its own section heading (a system's Access
   * section). Implies expanded.
   */
  embedded?: boolean;
  /** Called when access is modified */
  onChange?: () => void;
  /**
   * Set on a system: say that everything attached to it follows the teams
   * listed here, and how the any/all rule works for things on several systems.
   */
  attachedThingsFollow?: boolean;
  /** What it is called in sentences: "this system". */
  subject: string;
  /**
   * Slot for the access checker's "Why?" link, shown beside the read-only
   * explanation. Rendered by the access checker UI; unused here otherwise.
   */
  explainLink?: React.ReactNode;
  /**
   * Set when it follows the teams of the systems it is attached to (an
   * incident, a check, an SLO): those teams are listed first.
   */
  inheritedFrom?: InheritedFrom;
}

/**
 * Reusable component for managing team-based access to resources.
 *
 * Model: a team holds one of four roles on the resource (Viewer, Responder,
 * Editor, Owner) and read stays global unless "Private" is on. Adding a team
 * defaults to Editor, so the team can change the resource while everyone who can
 * already read it still can. Owner is the right to share with other teams, so
 * the whole editor is only editable by someone who may share (an Owner or an
 * administrator); everyone else sees the grants read-only plus who to ask.
 *
 * Used in System editor, Health Check editor, Incident/Maintenance forms.
 */
export const TeamAccessEditor: React.FC<TeamAccessEditorProps> = ({
  resourceType,
  resourceId,
  expanded: initialExpanded = false,
  compact = false,
  embedded = false,
  onChange,
  attachedThingsFollow = false,
  subject,
  explainLink,
  inheritedFrom,
}) => {
  const authClient = usePluginClient(AuthApi);
  const accessApi = useApi(accessApiRef);

  const [expanded, setExpanded] = useState(initialExpanded || embedded);
  const [selectedTeamId, setSelectedTeamId] = useState("");
  const [selectedRole, setSelectedRole] = useState<TeamRole>("editor");

  // Query: relation tuples + public marker for this object. One generic
  // endpoint replaces the old per-concept access + settings queries.
  const relationsRead = authClient.listObjectRelations.useGatedQuery(
    { objectType: resourceType, objectId: resourceId },
    { enabled: expanded && !!resourceId },
  );
  const relations = readyData(relationsRead);
  const trail = useAccessTrail({
    objectType: resourceType,
    objectId: resourceId,
    inheritedFrom,
    enabled: expanded && inheritedFrom !== undefined,
  });

  // Query: All teams
  const teamsRead = authClient.getTeams.useGatedQuery(
    {},
    { enabled: expanded && !!resourceId },
  );
  const teams = readyData(teamsRead) ?? [];

  // Whether THIS caller may EDIT the object's team access (that is, SHARE it).
  // Runs the same
  // delegation authz as the write procedures (global teams-admin, the object's
  // own manage rule, or membership of a team that manages this object), so the
  // write controls appear exactly when a write would be accepted - a read-only
  // viewer sees the grants but no add/remove/Manage/Private controls, and cannot
  // elevate. The backend re-checks on every write, so this is UX only.
  // No verdict (loading, failed) means no write controls: the safe fallback.
  const editVerdict = readyData(
    authClient.canManageObjectAccess.useGatedQuery(
      { objectType: resourceType, objectId: resourceId },
      { enabled: expanded && !!resourceId },
    ),
  );
  const canEdit = editVerdict?.allowed ?? false;

  // The caller's OWN teams, to warn before they revoke their own access (below).
  // `getMyTeams` carries no access rule - a caller may always read their own
  // memberships - so this is safe for every principal that can open the editor.
  const myTeamsData = readyData(
    authClient.getMyTeams.useGatedQuery(undefined, {
      enabled: expanded && !!resourceId,
    }),
  );
  const myTeamIds = new Set((myTeamsData?.teams ?? []).map((t) => t.id));

  // A global `auth.teams.manage` admin can always restore a grant they removed,
  // so the self-lockout warning is for everyone EXCEPT them.
  const { allowed: isGlobalTeamsAdmin } = accessApi.useAccess(
    authAccess.teams.manage,
  );

  const confirm = useConfirm();

  const loading =
    trail.loading ||
    relationsRead.state === "loading" || teamsRead.state === "loading";
  // An access-control surface MUST distinguish "failed to load" from "no
  // restrictions" — otherwise a fetch error makes a restricted resource look open.
  // A denied read is no answer either (it used to be a 403 error).
  const hasError =
    trail.error ||
    relationsRead.state === "error" ||
    teamsRead.state === "error" ||
    relationsRead.state === "denied" ||
    teamsRead.state === "denied";
  // Map relation tuples to the shape the editor renders: any relation grants
  // read; Editor and Owner also manage; Owner also shares. Privacy is the
  // inverse of the public marker.
  const accessList: TeamAccess[] = (relations?.teams ?? []).map((t) => ({
    teamId: t.teamId,
    teamName: t.teamName,
    role: t.relation,
    canRead: true,
    canManage: roleCan({ role: t.relation, action: "manage" }),
    canShare: roleCan({ role: t.relation, action: "share" }),
  }));
  const teamOnly = relations ? !relations.isPublic : false;
  const inheritedTexts = inheritedSummaries({
    lines: buildInheritedLines({
      parents: trail.parents,
      parentRelations: trail.parentRelations,
      directTeamIds: accessList.map((a) => a.teamId),
    }),
  });
  const memberCountOf = (teamId: string) =>
    teams.find((team) => team.id === teamId)?.memberCount;

  /** See `isSelfRevokingChange` - pure, unit-tested in `selfLockout.test.ts`. */
  const isSelfLockout = ({
    teamId,
    level = "manage",
  }: {
    teamId: string;
    level?: "manage" | "share";
  }): boolean =>
    isSelfRevokingChange({
      teamId,
      grants: accessList,
      myTeamIds,
      isGlobalTeamsAdmin,
      level,
    });

  // Mutations
  const setAccessMutation = authClient.writeRelation.useMutation({
    toast: { ok: CHANGES_SAVED },
    onSuccess: () => {
      setSelectedTeamId("");
      onChange?.();
    },
  });

  const removeAccessMutation = authClient.removeRelation.useMutation({
    toast: { ok: doneText({ thing: "Team access", done: "removed" }) },
    onSuccess: () => {
      onChange?.();
    },
  });

  const setSettingsMutation = authClient.setObjectPublic.useMutation({
    onSuccess: () => {
      onChange?.();
    },
  });

  // A failed change is shown inline next to the access list (never toast-only).
  const failedChange =
    setAccessMutation.error ??
    removeAccessMutation.error ??
    setSettingsMutation.error;
  const changeError = failedChange
    ? userFacingErrorText({ error: failedChange, fallback: "Could not change team access." })
    : undefined;

  const handleAddTeam = () => {
    if (!selectedTeamId) return;
    // A newly-added team defaults to Editor: the reason to scope a resource to
    // a team is to let that team change it (read is already global). The picker
    // next to it chooses any other role up front.
    setAccessMutation.mutate({
      objectType: resourceType,
      objectId: resourceId,
      teamId: selectedTeamId,
      relation: selectedRole,
    });
  };

  // Every change below asks first and says who can do what afterwards. For the
  // caller's own team it adds that they cannot undo it themselves.
  const handleUpdateRole = async (access: TeamAccess, role: TeamRole) => {
    if (role === access.role) return;
    const { teamId } = access;
    const locksMeOut =
      (!roleCan({ role, action: "manage" }) &&
        isSelfLockout({ teamId, level: "manage" })) ||
      (!roleCan({ role, action: "share" }) &&
        isSelfLockout({ teamId, level: "share" }));
    const confirmed = await confirm.confirmAction({
      action: "changeRole",
      name: `${access.teamName} on ${subject}`,
      effect: roleChangeEffect({
        thing: subject,
        role,
        memberCount: memberCountOf(teamId),
        locksMeOut,
      }),
    });
    if (!confirmed) return;
    setAccessMutation.mutate({
      objectType: resourceType,
      objectId: resourceId,
      teamId,
      relation: role,
    });
  };

  const handleUpdatePrivate = async (makePrivate: boolean) => {
    const confirmed = await confirm.confirmAction(
      makePrivate
        ? {
            action: "makePrivate",
            name: subject,
            effect: `Only ${accessList.map((a) => a.teamName).join(", ")} and administrators can see it. Everyone else loses access.`,
          }
        : {
            action: "endPrivate",
            name: subject,
            effect: "Everyone whose role allows it can see it again.",
          },
    );
    if (!confirmed) return;
    setSettingsMutation.mutate({
      objectType: resourceType,
      objectId: resourceId,
      isPublic: !makePrivate,
    });
  };

  const handleRemoveAccess = async ({ teamId, teamName }: TeamAccess) => {
    // Without any team left nobody could reach a private thing, so it stops
    // being private; the question says so.
    const endsPrivate = teamOnly && accessList.length === 1;
    const confirmed = await confirm.confirmAction({
      action: "remove",
      type: "team",
      name: `${teamName} from ${subject}`,
      effect: `${removeAccessEffect({
        attached: attachedThingsFollow,
        memberCount: memberCountOf(teamId),
        own:
          isSelfLockout({ teamId, level: "manage" }) ||
          isSelfLockout({ teamId, level: "share" }),
      })}${endsPrivate ? " It stops being private: everyone whose role allows it can see it." : ""}`,
    });
    if (!confirmed) return;
    if (endsPrivate) {
      // First, and only then the team: while it is private, its last team
      // cannot go.
      try {
        await setSettingsMutation.mutateAsync({
          objectType: resourceType,
          objectId: resourceId,
          isPublic: true,
        });
      } catch {
        // Shown next to the list (`failedChange`); the team keeps its access.
        return;
      }
    }
    try {
      await removeAccessMutation.mutateAsync({
        objectType: resourceType,
        objectId: resourceId,
        teamId,
      });
    } catch {
      // Shown next to the list (`failedChange`). The team kept its access, so
      // the privacy that ended for it comes back.
      if (endsPrivate) {
        setSettingsMutation.mutate({
          objectType: resourceType,
          objectId: resourceId,
          isPublic: false,
        });
      }
    }
  };

  const typedAccessList = accessList;
  const availableTeams = (teams as Team[]).filter(
    (t) => !typedAccessList.some((a) => a.teamId === t.id),
  );
  const adding = setAccessMutation.isPending;

  // A plain-language summary of the current effective access, always visible so
  // the "manage vs read" model is legible in the UI (not just the docs).
  // Derived via the shared helper so the read-only ResourceManagedBy indicator
  // stays semantically identical.
  const summary = deriveTeamAccessSummary({
    accessList: typedAccessList,
    teamOnly,
  });
  const statusText = (() => {
    switch (summary.kind) {
      case "open": {
        // The teams above already manage it.
        if (inheritedTexts.length > 0) return;
        return "No team yet. People whose role allows it can change it.";
      }
      case "private": {
        return `Private: only ${summary.teams.join(", ")} can see or change it.`;
      }
      case "managed": {
        return `Everyone whose role allows it can see it. ${summary.managingTeams.join(", ")} can change it.`;
      }
      case "readonly-grants": {
        return "Everyone whose role allows it can see it. None of the teams here can change it yet.";
      }
    }
  })();

  // Compact summary mode (collapsed button)
  if (!expanded) {
    return (
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setExpanded(true)}
          className="gap-1.5"
        >
          <Users2 className="h-4 w-4" />
          <span>Who can manage this</span>
          {typedAccessList.length > 0 && (
            <Badge variant="secondary" className="ml-1">
              {typedAccessList.length}
            </Badge>
          )}
        </Button>
      </div>
    );
  }

  const errorState = (
    <QueryErrorState
      compact
      error={
        relationsRead.state === "error"
          ? relationsRead.error
          : teamsRead.state === "error"
            ? teamsRead.error
            : undefined
      }
      resource="who can manage this"
      onRetry={() => {
        void relationsRead.refetch();
        void teamsRead.refetch();
      }}
    />
  );

  // Shared status banner.
  const statusBanner = statusText && (
    <p className="text-xs text-muted-foreground bg-surface-inset rounded-md p-2">
      {statusText}
    </p>
  );

  const inheritedList = inheritedTexts.length > 0 && (
    <ul className="space-y-1" aria-label="Teams of its systems">
      {inheritedTexts.map((text) => (
        <li key={text} className="flex items-center gap-1.5 text-sm text-foreground">
          <GitBranch aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          {text}
        </li>
      ))}
    </ul>
  );

  // Shared "Private" row. Always visible so the privacy control is discoverable
  // (it used to be hidden until a team was added). It is disabled to enable when
  // turning it on would strand the resource: with NO team at all (nobody could
  // reach it), or when teams exist but none can Manage (only a platform admin
  // could then change it). Turning it OFF is always allowed.
  const noTeamsYet = typedAccessList.length === 0;
  const noManagerYet = summary.kind === "readonly-grants";
  const privateRow = (
    <div className="flex items-center justify-between p-2 bg-surface-inset rounded-md">
      <div className="flex items-center gap-2">
        <Lock className="h-4 w-4 text-muted-foreground" />
        <span className="text-sm">Private</span>
        <span className="text-xs text-muted-foreground">
          {noTeamsYet
            ? "Add a team first."
            : noManagerYet
              ? "Give a team the Editor role first."
              : "Only the teams listed here can see it."}
        </span>
      </div>
      <Toggle
        checked={teamOnly}
        onCheckedChange={(on) => void handleUpdatePrivate(on)}
        disabled={!canEdit || noTeamsYet || (noManagerYet && !teamOnly)}
        ariaLabel="Private"
      />
    </div>
  );

  // Shared add-team row: pick a team and the role it gets. Owner is offered
  // because anyone who sees this row may share (that is what `canEdit` means).
  const addRow = canEdit && (
    <div className="flex flex-wrap gap-2">
      <Select value={selectedTeamId} onValueChange={setSelectedTeamId}>
        <SelectTrigger
          className="min-w-[12rem] flex-1"
          aria-label="Add a team"
        >
          <SelectValue placeholder={
              inheritedTexts.length > 0 || typedAccessList.length > 0
                ? "Add another team"
                : "Add a team"
            } />
        </SelectTrigger>
        <SelectContent>
          {availableTeams.length === 0 ? (
            <SelectItem value="_none" disabled>
              No teams available
            </SelectItem>
          ) : (
            availableTeams.map((team) => (
              <SelectItem key={team.id} value={team.id}>
                {team.name}
              </SelectItem>
            ))
          )}
        </SelectContent>
      </Select>
      <TeamRolePicker
        value={selectedRole}
        onChange={setSelectedRole}
        canShare
        ariaLabel="Role for the team you add"
      />
      <Button
        type="button"
        onClick={handleAddTeam}
        disabled={!selectedTeamId || adding}
      >
        <Plus className="mr-1.5 h-4 w-4" aria-hidden />
        Add team
      </Button>
    </div>
  );

  // Shared, keyboard-accessible access row: the team (a link to its page) and
  // its ONE role. Everything a team holds is a role (Viewer, Responder, Editor,
  // Owner), so a single picker replaces the old can-edit checkbox. Read-only
  // viewers see the role as text.
  const accessRow = (access: TeamAccess) => (
    <div
      key={access.teamId}
      className="flex flex-wrap items-center justify-between gap-2 p-2 bg-surface-inset rounded-md"
    >
      <div className="flex items-center gap-2 min-w-0">
        <Users2 className="h-4 w-4 text-muted-foreground shrink-0" />
        {/* The team NAME navigates to the team itself (members/managers). This
            is the "take me to the team" affordance. */}
        <Link
          to={`${resolveRoute(authRoutes.routes.teams)}?team=${access.teamId}`}
          className={cn(standaloneLinkClass, "font-medium text-sm truncate inline-flex items-center gap-1")}
          title={`Open ${access.teamName} to manage its members`}
        >
          <span className="truncate">{access.teamName}</span>
          <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" />
        </Link>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {canEdit ? (
          <>
            <TeamRolePicker
              value={access.role}
              onChange={(role) => void handleUpdateRole(access, role)}
              canShare
              ariaLabel={`Role of ${access.teamName}`}
            />
            <DeleteIconButton
              label={`Remove ${access.teamName}`}
              onClick={() => void handleRemoveAccess(access)}
            />
          </>
        ) : (
          <Badge variant="secondary">{teamRoleLabel({ role: access.role })}</Badge>
        )}
      </div>
    </div>
  );

  const body = loading ? (
    <Spinner label="Loading teams..." />
  ) : hasError ? (
    errorState
  ) : (
    <>
      {inheritedList}
      {statusBanner}
      {typedAccessList.length > 0 && (
        <div className="space-y-2">
          {typedAccessList.map((a) => accessRow(a))}
        </div>
      )}
      {addRow}
      <FormError>{changeError}</FormError>
      {privateRow}
      {!canEdit && (
        <p
          className="text-xs text-muted-foreground"
          data-testid="team-access-readonly-note"
        >
          {describeMissingAccess({
            subject,
            action: "share",
            teams: typedAccessList.map((a) => ({
              teamId: a.teamId,
              teamName: a.teamName,
              role: a.role,
            })),
            viewerTeamIds: [...myTeamIds],
          })}{" "}
          {explainLink ?? (
            <ExplainAccessLink
              subject={subject}
              target={{
                objectType: resourceType,
                objectId: resourceId,
                action: "share",
              }}
            />
          )}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Every team here can see {subject}, and its role decides what else it can do.
      </p>
      {attachedThingsFollow && (
        <p className="text-xs text-muted-foreground">
          {attachedThingsRuleText()}
        </p>
      )}
    </>
  );

  // Embedded: the host supplies the heading, so only the content renders.
  if (embedded) {
    return <div className="space-y-4">{body}</div>;
  }

  // Compact inline mode
  if (compact) {
    return (
      // bg-card, not transparent: this container renders directly on page
      // backdrops (detail pages have a decorative grid) - a bordered box
      // without its own opaque background lets the backdrop bleed through
      // the content (see .claude/rules/code-style-guide.md, opaque surfaces).
      <Panel padding="lg" className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-muted-foreground" />
            <span className="font-medium text-sm">Who can manage this</span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setExpanded(false)}
          >
            Collapse
          </Button>
        </div>
        {body}
      </Panel>
    );
  }

  // Card mode (default)
  return (
    <Card>
      <CardHeader>
        <CardHeaderRow>
          <CardTitle className="text-base flex items-center gap-2">
            <Shield className="h-4 w-4" />
            Who can manage this
          </CardTitle>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setExpanded(false)}
          >
            Collapse
          </Button>
        </CardHeaderRow>
      </CardHeader>
      <CardContent className="space-y-4">{body}</CardContent>
    </Card>
  );
};

export default TeamAccessEditor;
