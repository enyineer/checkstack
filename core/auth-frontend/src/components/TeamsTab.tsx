import React, { useState, useEffect } from "react";
import { useLocation, useNavigationType, useSearchParams } from "react-router";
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
  FormRow,
  Textarea,
  Spinner,
  QueryErrorState,
  DialogCancel,
  scrollShellTo,
  SaveChangesButton,
  usePageCreateAction,
} from "@checkstack/ui";
import { Plus, Crown } from "lucide-react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import { countLabel, userFacingErrorText, doneText, CHANGES_SAVED, requiredMessage } from "@checkstack/common";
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
  // Inline errors of the team dialog (never toast-only).
  const [saveAttempted, setSaveAttempted] = useState(false);

  const confirm = useConfirm();
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState<Team | undefined>();
  const [searchParams, setSearchParams] = useSearchParams();
  // The open team lives in the URL (`?team=<id>`), so a team page can be linked
  // to (the "Who can manage this" editor does) and the back button works.
  const selectedTeamId = searchParams.get("team") ?? undefined;

  // The list and the team share one address, so the shell keeps the scroll of
  // the list. A team opened from far down starts at its top; "back" is left
  // to the shell, which restores the place in the list.
  const navigationType = useNavigationType();
  const { hash } = useLocation();
  useEffect(() => {
    if (selectedTeamId && navigationType === "PUSH" && hash === "") scrollShellTo({ top: 0 });
  }, [selectedTeamId, navigationType, hash]);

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
    saveAttempted && !formName.trim() ? requiredMessage({ field: "name" }) : undefined;
  const failedSave = createTeamMutation.error ?? updateTeamMutation.error;
  const saveError = failedSave
    ? userFacingErrorText({ error: failedSave, fallback: "Could not save the team." })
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
        // `null` clears it; leaving it out would keep the stored text.
        description: formDescription.trim() || null,
      });
    } else {
      createTeamMutation.mutate({
        name: formName,
        description: formDescription || undefined,
      });
    }
  };

  const handleDeleteTeam = async (team: Team) => {
    const confirmed = await confirm.confirmDelete({
      type: "team",
      name: team.name,
      loses: `Its ${countLabel({ count: team.memberCount, singular: "member" })} lose the access this team gives them.`,
    });
    if (confirmed) deleteTeamMutation.mutate({ id: team.id });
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
          onClick: () => void handleDeleteTeam(team),
          disabledReason: canManageTeams
            ? undefined
            : "Only an administrator can delete teams",
        },
      ],
    }),
  };

  // Creating a team does not wait for the list.
  usePageCreateAction(
    canManageTeams && !selectedTeamId && (
      <Button onClick={handleCreateTeam}>
        <Plus className="h-4 w-4" />
        New team
      </Button>
    ),
  );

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
        canReadTeams && teamsRead.state !== "denied" ? (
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
            <Spinner label="Loading teams..." />
          )
        ) : (
          <p className="text-muted-foreground">
            Your role does not let you see the teams.
          </p>
        )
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
                ? "Its members and systems stay as they are."
                : "A team looks after systems together. Add its members afterwards."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <FormRow label="Name" htmlFor="name" required error={nameError}>
              <Input
                id="name"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="Payments"
                aria-invalid={nameError ? true : undefined}
              />
            </FormRow>
            <FormRow label="Description" htmlFor="description" optional>
              <Textarea
                id="description"
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                rows={3}
              />
            </FormRow>
            <FormError>{saveError}</FormError>
          </div>
          <DialogFooter>
            <DialogCancel
              onClick={() => setEditDialogOpen(false)}
              disabled={formSaving}
            >Cancel</DialogCancel>
            {editingTeam ? (
              <SaveChangesButton
                dirty={
                  formName !== editingTeam.name ||
                  formDescription !== (editingTeam.description ?? "")
                }
                pending={formSaving}
                onSave={handleSaveTeam}
              />
            ) : (
              <Button onClick={handleSaveTeam} disabled={formSaving}>
                {formSaving ? "Saving..." : "Create team"}
              </Button>
            )}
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
