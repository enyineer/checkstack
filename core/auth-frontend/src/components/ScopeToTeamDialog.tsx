import { loadErrorText } from "@checkstack/common";
import React, { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Label,
  useToast,
  toastError,
  DialogCancel,
} from "@checkstack/ui";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { AuthApi, authAccess } from "@checkstack/auth-common";
import type { TeamRole } from "@checkstack/common";
import { teamRoleLabel } from "../lib/team-roles.logic";
import { TeamRolePicker } from "./TeamRolePicker";

export interface ScopeToTeamDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Qualified resource type, e.g. "catalog.system". */
  resourceType: string;
  /** The resources to scope (id + display name). */
  resources: Array<{ id: string; name: string }>;
  /** Called after a (fully or partially) successful apply, e.g. to clear selection. */
  onApplied?: () => void;
}

/**
 * Additive bulk/single "scope these resources to a team" dialog. Grants the
 * chosen team a role (Viewer, Responder, Editor or Owner; Editor by default) on
 * every given resource. The resources stay globally readable (this never sets
 * private; privacy stays per-resource in the Access section). Owner, the right
 * to share, is only offered to a caller who may share. Write-only and additive,
 * so it can never present a model that diverges from the per-resource editor.
 */
export const ScopeToTeamDialog: React.FC<ScopeToTeamDialogProps> = ({
  open,
  onOpenChange,
  resourceType,
  resources,
  onApplied,
}) => {
  const authClient = usePluginClient(AuthApi);
  const toast = useToast();
  const [teamId, setTeamId] = useState("");
  const [role, setRole] = useState<TeamRole>("editor");
  const accessApi = useApi(accessApiRef);
  // Owner is the right to share. Only a platform administrator may share every
  // resource, so only they are offered Owner for an arbitrary selection; a team
  // Owner shares a single system from that system's Access section instead.
  const { allowed: canShare } = accessApi.useAccess(authAccess.teams.manage);
  const [applying, setApplying] = useState(false);
  // How many resources have been written so far this apply (drives the progress
  // label, since this is a sequential N-request operation).
  const [done, setDone] = useState(0);

  const teamsRead = authClient.getTeams.useGatedQuery({}, { enabled: open });
  // Picker options; the empty option below is only claimed for a ready read.
  const teams = readyData(teamsRead) ?? [];
  const setAccess = authClient.writeRelation.useMutation();

  const teamName = teams.find((t) => t.id === teamId)?.name ?? "the team";
  const count = resources.length;

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamId || count === 0) return;
    setApplying(true);
    setDone(0);
    let failures = 0;
    for (const resource of resources) {
      try {
        await setAccess.mutateAsync({
          objectType: resourceType,
          objectId: resource.id,
          teamId,
          relation: role,
        });
      } catch {
        failures += 1;
      }
      setDone((d) => d + 1);
    }
    setApplying(false);

    const ok = count - failures;
    if (failures === 0) {
      toast.success(
        `Scoped ${ok} ${ok === 1 ? "resource" : "resources"} to ${teamName}.`,
      );
    } else if (ok > 0) {
      toast.error(`Scoped ${ok} of ${count}; ${failures} failed`);
    } else {
      toastError(toast, "Could not scope to team", setAccess.error);
    }

    if (ok > 0) {
      onApplied?.();
      onOpenChange(false);
      setTeamId("");
      setRole("editor");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form noValidate onSubmit={handleApply}>
          <DialogHeader>
            <DialogTitle>
              Scope {count} {count === 1 ? "resource" : "resources"} to a team
            </DialogTitle>
            <DialogDescription>
              Give a team access to these resources. The team&apos;s members can
              reach them even without the global permission; this never removes
              anyone&apos;s existing access.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="scope-team" required>
                Team
              </Label>
              <Select value={teamId} onValueChange={setTeamId}>
                <SelectTrigger id="scope-team" aria-label="Team" autoFocus>
                  <SelectValue placeholder="Select a team" />
                </SelectTrigger>
                <SelectContent>
                  {teamsRead.state === "error" ? (
                    <SelectItem value="_none" disabled>
                      {loadErrorText({ thing: "the teams" })}
                    </SelectItem>
                  ) : teamsRead.state === "ready" ? teams.length === 0 ? (
                    <SelectItem value="_none" disabled>
                      No teams available
                    </SelectItem>
                  ) : (
                    teams.map((team) => (
                      <SelectItem key={team.id} value={team.id}>
                        {team.name}
                      </SelectItem>
                    ))
                  ) : (
                    <SelectItem value="_none" disabled>
                      {teamsRead.state === "denied"
                        ? "You cannot list teams"
                        : "Loading teams..."}
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="scope-access-level">Role</Label>
              <TeamRolePicker
                value={role}
                onChange={setRole}
                canShare={canShare}
                ariaLabel="Role"
                showSummary
              />
            </div>

            {teamId && (
              <p className="text-sm text-muted-foreground">
                <strong>{teamName}</strong>&apos;s members will hold the{" "}
                <strong>{teamRoleLabel({ role })}</strong> role on {count}{" "}
                {count === 1 ? "resource" : "resources"}, even members who
                don&apos;t have the global permission. On a system, everything
                attached to it follows that role. Anyone who can already read
                them still can. To hide a resource from everyone outside its
                teams, open it and use the Access section.
              </p>
            )}
          </div>

          <DialogFooter>
            <DialogCancel
              onClick={() => onOpenChange(false)}
              disabled={applying}
            >Cancel</DialogCancel>
            <Button type="submit" disabled={!teamId || count === 0 || applying}>
              {applying
                ? count > 1
                  ? `Scoping ${done}/${count}...`
                  : "Scoping..."
                : "Scope to team"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
