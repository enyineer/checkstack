import React, { useMemo, useState } from "react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmationModal,
  LoadingSpinner,
  toastError,
  useToast,
} from "@checkstack/ui";
import { Server, Trash2 } from "lucide-react";
import { useApi, usePluginClient, accessApiRef } from "@checkstack/frontend-api";
import { AuthApi, authAccess } from "@checkstack/auth-common";
import type { TeamRole } from "@checkstack/common";
import {
  systemsSummary,
  type TeamSystemRow,
} from "../lib/team-page.logic";
import { roleCan, teamRoleLabel } from "../lib/team-roles.logic";
import { ResourcePickerCombobox } from "./ResourcePickerCombobox";
import { TeamRolePicker } from "./TeamRolePicker";

export interface TeamSystemsSectionProps {
  teamId: string;
  /** The parent type the team looks after (the platform's "system" type). */
  parentType: string;
  /** The systems the team holds a role on, already named and sorted. */
  systems: readonly TeamSystemRow[];
  /** Whether the caller belongs to this team (lowering its role warns them). */
  callerInTeam: boolean;
}

/**
 * "Systems this team looks after": the team's role per system, with inline role
 * changes and an add-a-system picker. Changing a role is SHARING the system, so
 * a row is editable only for an administrator or an Owner of that system (one
 * batched query for all rows, never per row); everyone else sees the role as
 * text. The picker searches only systems the caller may share.
 */
export const TeamSystemsSection: React.FC<TeamSystemsSectionProps> = ({
  teamId,
  parentType,
  systems,
  callerInTeam,
}) => {
  const authClient = usePluginClient(AuthApi);
  const accessApi = useApi(accessApiRef);
  const toast = useToast();
  const { allowed: isAdmin } = accessApi.useAccess(authAccess.teams.manage);
  const [addRole, setAddRole] = useState<TeamRole>("editor");
  const [pendingLower, setPendingLower] = useState<{
    systemId: string;
    systemName: string;
    role: TeamRole;
  }>();

  const systemIds = useMemo(() => systems.map((s) => s.objectId), [systems]);
  const { data: shareable, isLoading: shareLoading } =
    authClient.listMyAccessibleResources.useQuery(
      { objectType: parentType, resourceIds: systemIds, action: "share" },
      { enabled: !isAdmin && systemIds.length > 0 },
    );
  const shareableIds = useMemo(
    () => new Set(shareable?.accessibleIds),
    [shareable],
  );
  const canShare = (id: string): boolean => isAdmin || shareableIds.has(id);

  const writeRole = authClient.writeRelation.useMutation({
    onError: (error) => toastError(toast, "Failed to change the role", error),
  });
  const removeRole = authClient.removeRelation.useMutation({
    onSuccess: () => toast.success("System removed from the team"),
    onError: (error) => toastError(toast, "Failed to remove the system", error),
  });
  const addSystem = authClient.writeRelation.useMutation({
    onSuccess: () => toast.success("System added to the team"),
    onError: (error) => toastError(toast, "Failed to add the system", error),
  });

  const changeRole = ({ row, role }: { row: TeamSystemRow; role: TeamRole }) => {
    // Lowering your OWN team below what you hold can strand you: you could no
    // longer share or change the system. Confirm before applying.
    const lowers =
      (roleCan({ role: row.role, action: "share" }) &&
        !roleCan({ role, action: "share" })) ||
      (roleCan({ role: row.role, action: "manage" }) &&
        !roleCan({ role, action: "manage" }));
    if (callerInTeam && !isAdmin && lowers) {
      setPendingLower({ systemId: row.objectId, systemName: row.name, role });
      return;
    }
    writeRole.mutate({
      objectType: parentType,
      objectId: row.objectId,
      teamId,
      relation: role,
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Server className="h-4 w-4" aria-hidden />
          Systems this team looks after
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          {systemsSummary({ count: systems.length })}
        </p>

        {shareLoading && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <LoadingSpinner /> Checking what you can share...
          </div>
        )}

        {systems.length > 0 && (
          <ul className="space-y-1.5" aria-label="Systems and team roles">
            {systems.map((row) => {
              const editable = canShare(row.objectId);
              if (row.deleted) {
                // The system no longer exists: only the leftover grant can go.
                return (
                  <li
                    key={row.objectId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface-inset p-2"
                  >
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-muted-foreground">
                      {row.name}
                    </span>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">
                        {teamRoleLabel({ role: row.role })}
                      </Badge>
                      {isAdmin && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            removeRole.mutate({
                              objectType: parentType,
                              objectId: row.objectId,
                              teamId,
                            })
                          }
                          aria-label="Remove the grant on a deleted system"
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      )}
                    </div>
                  </li>
                );
              }
              return (
                <li
                  key={row.objectId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface-inset p-2"
                >
                  <span
                    className="min-w-0 flex-1 truncate text-sm font-medium"
                    title={row.name}
                  >
                    {row.name}
                  </span>
                  {editable ? (
                    <div className="flex items-center gap-2">
                      <TeamRolePicker
                        value={row.role}
                        onChange={(role) => changeRole({ row, role })}
                        canShare
                        ariaLabel={`Role of this team on ${row.name}`}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          removeRole.mutate({
                            objectType: parentType,
                            objectId: row.objectId,
                            teamId,
                          })
                        }
                        aria-label={`Remove ${row.name} from this team`}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  ) : (
                    <Badge
                      variant="secondary"
                      title="Only an Owner of this system or an administrator can change this role."
                    >
                      {teamRoleLabel({ role: row.role })}
                    </Badge>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <div className="space-y-2 rounded-md border border-dashed border-border p-2">
          <p className="text-xs font-medium">Add a system</p>
          <div className="flex flex-wrap items-start gap-2">
            <ResourcePickerCombobox
              resourceType={parentType}
              shareableOnly
              excludeIds={systemIds}
              disabled={addSystem.isPending}
              placeholder="Search systems by name"
              onSelect={(resource) =>
                addSystem.mutate({
                  objectType: parentType,
                  objectId: resource.id,
                  teamId,
                  relation: addRole,
                })
              }
            />
            <TeamRolePicker
              value={addRole}
              onChange={setAddRole}
              canShare
              ariaLabel="Role for the system you add"
            />
          </div>
          <p className="text-[11px] text-muted-foreground">
            Only systems you can share are listed: you are an Owner of them, or
            an administrator. The team gets the role you pick on the system and
            on everything attached to it.
          </p>
        </div>
      </CardContent>

      <ConfirmationModal
        isOpen={!!pendingLower}
        onClose={() => setPendingLower(undefined)}
        onConfirm={() => {
          if (pendingLower) {
            writeRole.mutate({
              objectType: parentType,
              objectId: pendingLower.systemId,
              teamId,
              relation: pendingLower.role,
            });
          }
          setPendingLower(undefined);
        }}
        title="Lower your own team's role?"
        message={`You belong to this team. If you set ${pendingLower?.systemName ?? "this system"} to ${pendingLower ? teamRoleLabel({ role: pendingLower.role }) : "a lower role"} you may no longer be able to ${pendingLower && roleCan({ role: pendingLower.role, action: "manage" }) ? "share it" : "change it"}, and you cannot restore the role yourself. An administrator or another Owner would have to.`}
        confirmText="Lower role"
        variant="warning"
      />
    </Card>
  );
};
