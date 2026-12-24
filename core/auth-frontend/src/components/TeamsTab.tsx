import React, { useState, useEffect } from "react";
import { useSearchParams } from "react-router";
import {
  DataTable,
  type ListColumns,
  Button,
  EmptyState,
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
import { Plus, Crown } from "lucide-react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import { extractErrorMessage, doneText, CHANGES_SAVED, requiredMessage } from "@checkstack/common";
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
    toast: { ok: doneText({ thing: "Team", done: "created" }) },
    onSuccess: () => {
      setEditDialogOpen(false);
      void onDataChange();
    },
  });

  const updateTeamMutation = authClient.updateTeam.useMutation({
    toast: { ok: CHANGES_SAVED },
    onSuccess: () => {
      setEditDialogOpen(false);
      void onDataChange();
    },
  });

  const deleteTeamMutation = authClient.deleteTeam.useMutation({
    toast: { ok: doneText({ thing: "Team", done: "deleted" }), fail: "Could not delete the team" },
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
    saveAttempted && !formName.trim() ? requiredMessage({ field: "team name" }) : undefined;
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
    const confirmed = await confirm.confirmDelete({
      type: "team",
      name: teams.find((team) => team.id === id)?.name ?? "this team",
      loses: "Its members lose the access it gives them.",
    });
    if (confirmed) deleteTeamMutation.mutate({ id });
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

  const columns: ListColumns<Team> = {
    name: {
      id: "team",
      text: (team) => team.name,
      description: (team) => team.description,
      searchValue: (team) => team.description,
      // The team opens in place, its id in the URL (`?team=<id>`).
      to: (team) => `?team=${encodeURIComponent(team.id)}`,
      badge: (team) => (team.isManager ? <ManagerPill /> : undefined),
    },
    facts: [
      {
        id: "members",
        header: "Members",
        priority: "high",
        card: true,
        width: "9rem",
        numeric: true,
        sortValue: (team) => team.memberCount,
        cell: (team) => countCell({ count: team.memberCount, noun: "member" }),
      },
      {
        id: "systems",
        header: "Systems",
        priority: "medium",
        card: true,
        width: "9rem",
        numeric: true,
        sortValue: (team) => team.systemCount,
        cell: (team) => countCell({ count: team.systemCount, noun: "system" }),
      },
    ],
    actions: (team) => ({
      primary: {
        kind: "edit",
        onClick: () => handleEditTeam(team),
        disabledReason:
          !team.isManager && !canManageTeams
            ? "You can only edit teams you manage"
            : undefined,
      },
      more: [
        {
          kind: "delete",
          onClick: () => void handleDeleteTeam(team.id),
          disabledReason: canManageTeams
            ? undefined
            : "Only a platform admin can delete teams",
        },
      ],
    }),
  };

  // Creating a team does not wait for the list.
  const newTeam = canManageTeams ? (
    <Button onClick={handleCreateTeam}>
      <Plus className="h-4 w-4 mr-2" />
      New team
    </Button>
  ) : undefined;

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
        {canReadTeams && teamsRead.state !== "denied" ? (
          teamsRead.state === "error" ? (
            <QueryErrorState
              error={teamsRead.error}
              onRetry={() => void teamsRead.refetch()}
              resource="teams"
            />
          ) : teamsRead.state === "ready" ? (
            <DataTable
              noun={{ singular: "team", plural: "teams" }}
              data={teamList}
              columns={columns}
              getRowId={(team) => team.id}
              defaultSort={{ columnId: "team", direction: "asc" }}
              toolbar={createScope.visible ? newTeam : undefined}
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
            />
          ) : (
            <>
              <div className="flex justify-end">{newTeam}</div>
              <div className="flex justify-center py-8">
                <LoadingSpinner />
              </div>
            </>
          )
        ) : (
          <p className="text-muted-foreground">
            You don't have access to view teams.
          </p>
        )}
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
              <Label htmlFor="description" optional>
                Description
              </Label>
              <Textarea
                id="description"
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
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
              {formSaving ? "Saving..." : editingTeam ? "Save changes" : "Create team"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

/**
 * "You manage this team" tag: a flat bordered label with the Crown icon. It
 * is a role, not a status, so it carries no status color.
 */
const ManagerPill: React.FC = () => (
  <span className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded border border-border-strong bg-card px-2 py-0.5 text-xs font-medium text-foreground">
    <Crown className="h-3 w-3" />
    Manager
  </span>
);

/** A count with its noun, the number in tabular digits ("3 systems"). */
function countCell({ count, noun }: { count: number; noun: string }) {
  return (
    <>
      <span className="text-sm font-semibold tabular-nums text-foreground">
        {count}
      </span>{" "}
      <span className="text-xs text-muted-foreground">
        {noun}
        {count === 1 ? "" : "s"}
      </span>
    </>
  );
}
