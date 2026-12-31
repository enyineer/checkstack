import { countLabel } from "@checkstack/common";
import React, { useState } from "react";
import {
  QueryErrorState,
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
import { TeamRolePicker } from "./TeamRolePicker";

export interface ScopeToTeamDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Qualified resource type, e.g. "catalog.system". */
  resourceType: string;
  /** What one of them is called: "system", "group". */
  noun: string;
  /** What the team gets access to (id + display name). */
  resources: Array<{ id: string; name: string }>;
  /** Called after a (fully or partially) successful apply, e.g. to clear selection. */
  onApplied?: () => void;
}

/**
 * "Give a team access to ..." for one or several things of a kind. Grants the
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
  noun,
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
  const things = countLabel({ count, singular: noun });
  const one = count === 1 ? resources[0]?.name : undefined;
  const target = one ?? things;
  const them = count === 1 ? "it" : "them";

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
        `${teamName} now has access to ${target}.`,
      );
    } else if (ok > 0) {
      toast.error(
        `${teamName} got access to ${ok} of ${things}. The other ${failures} failed.`,
      );
    } else {
      toastError(toast, "Could not give the team access", setAccess.error);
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
              Give a team access to {target}
            </DialogTitle>
            <DialogDescription>
              Its members can open {count === 1 ? `this ${noun}` : `these ${noun}s`} even if their role does
              not include {them}. Nobody loses access.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="scope-team" required>
                Owning team
              </Label>
              <Select value={teamId} onValueChange={setTeamId}>
                <SelectTrigger id="scope-team" aria-label="Owning team" autoFocus>
                  <SelectValue placeholder="Choose a team" />
                </SelectTrigger>
                <SelectContent>
                  {teamsRead.state === "ready" ? teams.length === 0 ? (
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
              {teamsRead.state === "error" && (
                <QueryErrorState
                  compact
                  error={teamsRead.error}
                  resource="the teams"
                  onRetry={() => void teamsRead.refetch()}
                />
              )}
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

          </div>

          <DialogFooter>
            <DialogCancel
              onClick={() => onOpenChange(false)}
              disabled={applying}
            >Cancel</DialogCancel>
            <Button type="submit" disabled={!teamId || count === 0 || applying}>
              {applying
                ? count > 1
                  ? `Saving ${done} of ${count}...`
                  : "Saving..."
                : "Give access"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
