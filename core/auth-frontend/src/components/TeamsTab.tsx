import React, { useState, useEffect } from "react";
import { useSearchParams } from "react-router";
import {
  Card,
  CardHeader,
  CardHeaderRow,
  CardTitle,
  CardContent,
  DataTable,
  type DataTableColumn,
  Button,
  EmptyState,
  RowActions,
  RowAction,
  useConfirm,
  FormError,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  Input,
  Label,
  Textarea,
  LoadingSpinner,
  QueryErrorState,
  DialogCancel,
  CreateActionOwnerContext,
  useCreateActionScope,
} from "@checkstack/ui";
import { Plus, Edit, Trash, Users2, Crown } from "lucide-react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import { extractErrorMessage } from "@checkstack/common";
import { TeamDetailView } from "./TeamDetailView";

interface Team {
  id: string;
  name: string;
  description?: string | null;
  memberCount: number;
  /** Systems the team looks after. */
  systemCount: number;
  isManager: boolean;
}

export interface TeamsTabProps {
  canReadTeams: boolean;
  canManageTeams: boolean;
  onDataChange: () => Promise<void>;
}

export const TeamsTab: React.FC<TeamsTabProps> = ({
  canReadTeams,
  canManageTeams,
  onDataChange,
}) => {
  const authClient = usePluginClient(AuthApi);
  // The header "New team" yields to the empty state's own while no team exists.
  const createScope = useCreateActionScope();
  // Inline errors of the team dialog (never toast-only).
  const [saveAttempted, setSaveAttempted] = useState(false);

  const confirm = useConfirm();
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState<Team | undefined>();
  const [searchParams, setSearchParams] = useSearchParams();
  // The open team lives in the URL (`?team=<id>`), so a team page can be linked
  // to (the "Who can change this" editor does) and the back button works.
  const selectedTeamId = searchParams.get("team") ?? undefined;

  // Team form state
  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");

  // Query: Teams list
  const teamsRead = authClient.getTeams.useGatedQuery(
    {},
    { enabled: canReadTeams },
  );
  const teams = readyData(teamsRead) ?? [];

  // Mutations
  const createTeamMutation = authClient.createTeam.useMutation({
    toast: { ok: "Team created successfully" },
    onSuccess: () => {
      setEditDialogOpen(false);
      void onDataChange();
    },
  });

  const updateTeamMutation = authClient.updateTeam.useMutation({
    toast: { ok: "Team updated successfully" },
    onSuccess: () => {
      setEditDialogOpen(false);
      void onDataChange();
    },
  });

  const deleteTeamMutation = authClient.deleteTeam.useMutation({
    toast: { ok: "Team deleted successfully", fail: "Failed to delete team" },
    onSuccess: () => {
      void onDataChange();
    },
  });

  // Reset form when dialog closes
  useEffect(() => {
    if (!editDialogOpen) {
      setEditingTeam(undefined);
      setFormName("");
      setFormDescription("");
      setSaveAttempted(false);
      createTeamMutation.reset();
      updateTeamMutation.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset on close only
  }, [editDialogOpen]);

  const nameError =
    saveAttempted && !formName.trim() ? "Enter a team name." : undefined;
  const failedSave = createTeamMutation.error ?? updateTeamMutation.error;
  const saveError = failedSave
    ? extractErrorMessage(failedSave, "Could not save the team.")
    : undefined;

  const handleCreateTeam = () => {
    setEditingTeam(undefined);
    setFormName("");
    setFormDescription("");
    setEditDialogOpen(true);
  };

  const handleEditTeam = (team: Team) => {
    setEditingTeam(team);
    setFormName(team.name);
    setFormDescription(team.description ?? "");
    setEditDialogOpen(true);
  };

  const handleSaveTeam = () => {
    setSaveAttempted(true);
    if (!formName.trim()) return;

    if (editingTeam) {
      updateTeamMutation.mutate({
        id: editingTeam.id,
        name: formName,
        description: formDescription || undefined,
      });
    } else {
      createTeamMutation.mutate({
        name: formName,
        description: formDescription || undefined,
      });
    }
  };

  const handleDeleteTeam = async (id: string) => {
    const confirmed = await confirm({
      title: "Delete team",
      description:
        "Are you sure you want to delete this team? All resource access grants associated with this team will be removed. This action cannot be undone.",
      variant: "danger",
    });
    if (confirmed) deleteTeamMutation.mutate({ id });
  };

  const openTeam = (teamId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set("team", teamId);
    setSearchParams(next);
  };

  const closeTeam = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("team");
    setSearchParams(next);
  };

  const teamList = teams as Team[];
  const selectedTeam = teamList.find((t) => t.id === selectedTeamId);
  // Only drives the "you are in this team" warnings (neutral fallback).
  const myTeamsData = readyData(
    authClient.getMyTeams.useGatedQuery(undefined, {
      enabled: !!selectedTeamId,
    }),
  );
  const callerInSelectedTeam = (myTeamsData?.teams ?? []).some(
    (t) => t.id === selectedTeamId,
  );

  const formSaving =
    createTeamMutation.isPending || updateTeamMutation.isPending;

  const columns: DataTableColumn<Team>[] = [
    {
      id: "team",
      header: "Team",
      sortValue: (team) => team.name,
      searchValue: (team) => `${team.name} ${team.description ?? ""}`,
      cell: (team) => (
        <div className="flex flex-col gap-1">
          <Button
            variant="link"
            size="inline"
            onClick={() => openTeam(team.id)}
            className="w-fit text-left text-sm font-semibold text-foreground"
          >
            {team.name}
          </Button>
          {team.description && (
            <span className="text-xs text-muted-foreground">
              {team.description}
            </span>
          )}
          {team.isManager && <ManagerPill />}
        </div>
      ),
    },
    {
      id: "members",
      header: "Members",
      headClassName: "text-right",
      cellClassName: "text-right",
      sortValue: (team) => team.memberCount,
      cell: (team) => (
        <>
          <span className="text-sm font-semibold tabular-nums text-foreground">
            {team.memberCount}
          </span>{" "}
          <span className="text-xs text-muted-foreground">
            member{team.memberCount === 1 ? "" : "s"}
          </span>
        </>
      ),
    },
    {
      id: "systems",
      header: "Systems",
      headClassName: "text-right",
      cellClassName: "text-right",
      sortValue: (team) => team.systemCount,
      cell: (team) => (
        <>
          <span className="text-sm font-semibold tabular-nums text-foreground">
            {team.systemCount}
          </span>{" "}
          <span className="text-xs text-muted-foreground">
            system{team.systemCount === 1 ? "" : "s"}
          </span>
        </>
      ),
    },
    {
      id: "actions",
      header: "Actions",
      headClassName: "text-right",
      cellClassName: "text-right",
      cell: (team) => (
        <TeamActions
          team={team}
          canManageTeams={canManageTeams}
          onManage={openTeam}
          onEdit={handleEditTeam}
          onDelete={(id) => void handleDeleteTeam(id)}
        />
      ),
    },
  ];

  return (
    <>
      {selectedTeamId && canReadTeams ? (
        <TeamDetailView
          teamId={selectedTeamId}
          canManageTeams={canManageTeams}
          isManagerOfTeam={selectedTeam?.isManager ?? false}
          callerInTeam={callerInSelectedTeam}
          onBack={closeTeam}
        />
      ) : (
      <CreateActionOwnerContext.Provider value={createScope.value}>
      <Card>
        <CardHeader>
          <CardHeaderRow>
            <CardTitle>Team management</CardTitle>
            {canManageTeams && createScope.visible && (
              <Button onClick={handleCreateTeam} size="sm">
                <Plus className="h-4 w-4 mr-2" />
                New team
              </Button>
            )}
          </CardHeaderRow>
        </CardHeader>
        <CardContent>
          {canReadTeams && teamsRead.state !== "denied" ? (
            teamsRead.state === "error" ? (
              <QueryErrorState
                error={teamsRead.error}
                onRetry={() => void teamsRead.refetch()}
                resource="teams"
              />
            ) : teamsRead.state === "ready" ? (
              <DataTable
                data={teamList}
                columns={columns}
                getRowId={(team) => team.id}
                searchPlaceholder="Search teams..."
                defaultSort={{ columnId: "team", direction: "asc" }}
                getRowProps={() => ({
                  className: "hover:bg-surface-inset transition-colors",
                })}
                emptyState={
                  <EmptyState
                    title="No teams yet"
                    description="Teams own systems and decide who can change them. Create a team to give people access."
                    actions={
                      canManageTeams ? (
                        <Button onClick={handleCreateTeam}>
                          <Plus className="h-4 w-4 mr-2" />
                          New team
                        </Button>
                      ) : undefined
                    }
                    ownsCreateAction
                  />
                }
                noResultsState={
                  <p className="text-muted-foreground">
                    No teams match your search.
                  </p>
                }
                renderMobileCard={(team) => (
                  <div className="group">
                    <div className="relative overflow-hidden rounded-lg border border-border bg-card p-[var(--d-pad)] transition-colors group-hover:border-border-strong">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-base font-semibold text-foreground">
                            {team.name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {team.memberCount} member
                            {team.memberCount === 1 ? "" : "s"} &middot;{" "}
                            {team.systemCount} system
                            {team.systemCount === 1 ? "" : "s"}
                          </p>
                          {team.description && (
                            <p className="truncate text-xs text-muted-foreground">
                              {team.description}
                            </p>
                          )}
                        </div>
                        {team.isManager && <ManagerPill />}
                      </div>
                      <div className="mt-3 pl-2">
                        <TeamActions
                          team={team}
                          canManageTeams={canManageTeams}
                          onManage={openTeam}
                          onEdit={handleEditTeam}
                          onDelete={(id) => void handleDeleteTeam(id)}
                        />
                      </div>
                    </div>
                  </div>
                )}
              />
            ) : (
              <div className="flex justify-center py-8">
                <LoadingSpinner />
              </div>
            )
          ) : (
            <p className="text-muted-foreground">
              You don't have access to view teams.
            </p>
          )}
        </CardContent>
      </Card>
      </CreateActionOwnerContext.Provider>
      )}

      {/* Create/Edit team dialog */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingTeam ? "Edit team" : "New team"}
            </DialogTitle>
            <DialogDescription>
              {editingTeam
                ? "Update the team details below."
                : "Create a new team to organize resource access."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label htmlFor="name" required>
                Name
              </Label>
              <Input
                id="name"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="Team name"
                aria-invalid={nameError ? true : undefined}
                aria-describedby={nameError ? "team-name-error" : undefined}
              />
              <FormError id="team-name-error">{nameError}</FormError>
            </div>
            <div>
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                placeholder="Optional description"
                rows={3}
              />
            </div>
            <FormError>{saveError}</FormError>
          </div>
          <DialogFooter>
            <DialogCancel
              onClick={() => setEditDialogOpen(false)}
              disabled={formSaving}
            >Cancel</DialogCancel>
            <Button onClick={handleSaveTeam} disabled={formSaving}>
              {formSaving ? "Saving..." : editingTeam ? "Update" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

/**
 * "You manage this team" tag: a flat bordered label with the Crown icon. It
 * is a role, not a status, so it carries no status colour.
 */
const ManagerPill: React.FC = () => (
  <span className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded border border-border-strong bg-card px-2 py-0.5 text-xs font-medium text-foreground">
    <Crown className="h-3 w-3" />
    Manager
  </span>
);

interface TeamActionsProps {
  team: Team;
  canManageTeams: boolean;
  onManage: (teamId: string) => void;
  onEdit: (team: Team) => void;
  onDelete: (teamId: string) => void;
}

/**
 * Shared per-team action buttons, rendered both in the desktop table cell
 * and the mobile card so action availability stays consistent.
 */
const TeamActions: React.FC<TeamActionsProps> = ({
  team,
  canManageTeams,
  onManage,
  onEdit,
  onDelete,
}) => (
  <RowActions>
    <RowAction
      icon={Users2}
      label={`Open ${team.name} (systems, members and access)`}
      title="Open team: systems, members and access"
      onClick={() => onManage(team.id)}
    />
    <RowAction
      icon={Edit}
      label={`Edit ${team.name}`}
      onClick={() => onEdit(team)}
      disabled={!team.isManager && !canManageTeams}
      title={
        !team.isManager && !canManageTeams
          ? "You can only edit teams you manage"
          : "Edit team name and description"
      }
    />
    <RowAction
      icon={Trash}
      label={`Delete ${team.name}`}
      tone="destructive"
      onClick={() => onDelete(team.id)}
      disabled={!canManageTeams}
      title={
        canManageTeams
          ? "Delete team"
          : "Only a platform admin can delete teams"
      }
    />
  </RowActions>
);
