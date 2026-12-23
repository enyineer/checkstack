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
  useToast,
  LoadingSpinner,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Toggle,
  useConfirm,
  Panel,
} from "@checkstack/ui";
import {
  Plus,
  Trash,
  Users2,
  Shield,
  Lock,
  AlertCircle,
  ExternalLink,
} from "lucide-react";
import { Link } from "react-router";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { AuthApi, authAccess, authRoutes } from "@checkstack/auth-common";
import { extractErrorMessage, resolveRoute, doneText, CHANGES_SAVED, loadErrorText } from "@checkstack/common";
import type { TeamRole } from "@checkstack/common";
import { deriveTeamAccessSummary } from "../lib/deriveTeamAccessSummary";
import { isSelfRevokingChange } from "../lib/selfLockout";
import { roleCan, teamRoleLabel } from "../lib/team-roles.logic";
import { attachedThingsRuleText } from "../lib/inherited-access.logic";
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
  /** What the resource is called in sentences ("this system"). */
  subject?: string;
  /**
   * Slot for the access checker's "Why?" link, shown beside the read-only
   * explanation. Rendered by the access checker UI; unused here otherwise.
   */
  explainLink?: React.ReactNode;
  /**
   * Set when the resource follows the teams of the systems it is attached to
   * (an incident, a check, an SLO): the "no team" line then says so instead of
   * claiming nobody can change it. The noun is the parent ("system").
   */
  inheritsAccessFrom?: string;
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
  subject = "this resource",
  explainLink,
  inheritsAccessFrom,
}) => {
  const authClient = usePluginClient(AuthApi);
  const accessApi = useApi(accessApiRef);
  const toast = useToast();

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
  /**
   * Self-lockout guard: revoking your OWN team's only edit grant cannot be
   * undone by you afterwards, so it is confirmed rather than instant.
   */
  const confirmSelfRevoke = ({
    teamName,
    lost,
  }: {
    teamName: string;
    lost: "change" | "share";
  }) =>
    confirm.confirmAction({
      action: "remove",
      type: "access",
      name: "your own team's access",
      effect:
        lost === "share"
          ? `${teamName} is the only team of yours that is an Owner of ${subject}. If you continue you will no longer be able to share it with other teams or restore this role yourself. An administrator would have to grant it back.`
          : `${teamName} is the only team of yours that can edit ${subject}. If you continue you will no longer be able to change it or restore this role yourself. An administrator would have to grant it back.`,
    });

  const loading =
    relationsRead.state === "loading" || teamsRead.state === "loading";
  // An access-control surface MUST distinguish "failed to load" from "no
  // restrictions" — otherwise a fetch error makes a restricted resource look open.
  // A denied read is no answer either (it used to be a 403 error).
  const hasError =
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
    ? extractErrorMessage(failedChange, "Could not change team access.")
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

  const handleUpdateRole = async (teamId: string, role: TeamRole) => {
    const apply = () =>
      setAccessMutation.mutate({
        objectType: resourceType,
        objectId: resourceId,
        teamId,
        relation: role,
      });

    // Lowering YOUR OWN team can strand you: below Editor you could no longer
    // change this resource, below Owner nobody of yours could restore sharing.
    // Neither can be undone by you afterwards, so confirm first.
    const losesManage =
      !roleCan({ role, action: "manage" }) &&
      isSelfLockout({ teamId, level: "manage" });
    const losesShare =
      !roleCan({ role, action: "share" }) &&
      isSelfLockout({ teamId, level: "share" });
    if (losesManage || losesShare) {
      const teamName =
        accessList.find((a) => a.teamId === teamId)?.teamName ?? "your team";
      const confirmed = await confirmSelfRevoke({
        teamName,
        lost: losesManage ? "change" : "share",
      });
      if (!confirmed) return;
    }
    apply();
  };

  const handleUpdateSettings = (newTeamOnly: boolean) => {
    setSettingsMutation.mutate({
      objectType: resourceType,
      objectId: resourceId,
      isPublic: !newTeamOnly,
    });
  };

  const handleRemoveAccess = async (teamId: string) => {
    const apply = () => {
      removeAccessMutation.mutate({
        objectType: resourceType,
        objectId: resourceId,
        teamId,
      });

      // If this was the last team, turn off "Private to teams" so the resource
      // doesn't end up locked-down with no team able to reach it. Surface it.
      const remainingTeams = accessList.filter((a) => a.teamId !== teamId);
      if (remainingTeams.length === 0 && teamOnly) {
        setSettingsMutation.mutate({
          objectType: resourceType,
          objectId: resourceId,
          isPublic: true,
        });
        toast.info("Private turned off - no teams remain");
      }
    };

    // Removing YOUR OWN team's only Editor or Owner grant is a one-way door.
    const losesManage = isSelfLockout({ teamId, level: "manage" });
    const losesShare = isSelfLockout({ teamId, level: "share" });
    if (losesManage || losesShare) {
      const teamName =
        accessList.find((a) => a.teamId === teamId)?.teamName ?? "your team";
      const confirmed = await confirmSelfRevoke({
        teamName,
        lost: losesManage ? "change" : "share",
      });
      if (!confirmed) return;
    }
    apply();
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
        return inheritsAccessFrom
          ? `The teams of the ${inheritsAccessFrom}s it is attached to can change this. Add a team to give another team access.`
          : "No team is assigned. People whose role allows it can view and change it. Add a team to give it an owner.";
      }
      case "private": {
        return `Private: only ${summary.teams.join(", ")} can view or change this.`;
      }
      case "managed": {
        return `Everyone who can view this kind of item can view it. ${summary.managingTeams.join(", ")} can change it.`;
      }
      case "readonly-grants": {
        return "Everyone who can view this kind of item can view it. The teams added so far can view or respond to it, but none can change it yet.";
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
          <span>Who can change this</span>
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
    <FormError className="flex items-center gap-2 py-2">
      <AlertCircle className="h-4 w-4" />
      {loadErrorText({ thing: "the team access" })} Retry or reopen the editor.
    </FormError>
  );

  // Shared status banner.
  const statusBanner = (
    <p className="text-xs text-muted-foreground bg-surface-inset rounded-md p-2">
      {statusText}
    </p>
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
            ? "(add a team first to hide this from everyone else)"
            : noManagerYet
              ? "(give a team the Editor role before making this private)"
              : "(hide it from everyone else; only the teams listed below can see it)"}
        </span>
      </div>
      <Toggle
        checked={teamOnly}
        onCheckedChange={handleUpdateSettings}
        disabled={!canEdit || noTeamsYet || (noManagerYet && !teamOnly)}
        ariaLabel="Private (hide from everyone else)"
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
          aria-label="Add a team that can change this"
        >
          <SelectValue placeholder="Add a team" />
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
        size="icon"
        aria-label="Add team"
      >
        <Plus className="h-4 w-4" />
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
          className="font-medium text-sm truncate hover:underline inline-flex items-center gap-1"
          title={`Open ${access.teamName} to manage its members`}
        >
          <span className="truncate">{access.teamName}</span>
          <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground" />
        </Link>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {canEdit ? (
          <>
            <TeamRolePicker
              value={access.role}
              onChange={(role) => handleUpdateRole(access.teamId, role)}
              canShare
              ariaLabel={`Role of ${access.teamName}`}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => handleRemoveAccess(access.teamId)}
              aria-label={`Remove ${access.teamName} access`}
            >
              <Trash className="h-4 w-4 text-destructive" />
            </Button>
          </>
        ) : (
          <Badge variant="secondary">{teamRoleLabel({ role: access.role })}</Badge>
        )}
      </div>
    </div>
  );

  const body = loading ? (
    <div className="flex justify-center py-4">
      <LoadingSpinner />
    </div>
  ) : hasError ? (
    errorState
  ) : (
    <>
      {statusBanner}
      {privateRow}
      {addRow}
      <FormError>{changeError}</FormError>
      <div className="space-y-2">
        {typedAccessList.map((a) => accessRow(a))}
      </div>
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
        Every team added here can <strong>view</strong> {subject}, even members
        who don&apos;t have the global read permission. The role decides the
        rest: a <strong>Responder</strong> can act on it, an{" "}
        <strong>Editor</strong> can change it, an <strong>Owner</strong> can
        also share it with other teams. Anyone who can already read it still
        can. Select a team name to manage its members.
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
            <span className="font-medium text-sm">Who can change this</span>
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
            Who can change this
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
