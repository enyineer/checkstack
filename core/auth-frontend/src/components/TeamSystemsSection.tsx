import React, { useMemo, useState } from "react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  useConfirm,
  Spinner,
  DeleteIconButton,
} from "@checkstack/ui";
import { Server } from "lucide-react";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { AuthApi, authAccess } from "@checkstack/auth-common";
import type { TeamRole } from "@checkstack/common";
import {
  systemsSummary,
  type TeamSystemRow,
} from "../lib/team-page.logic";
import { roleCan, teamRoleLabel } from "../lib/team-roles.logic";
import { removeAccessEffect, roleChangeEffect } from "../lib/access-questions.logic";
import { ResourcePickerCombobox, type PickedResource } from "./ResourcePickerCombobox";
import { TeamRolePicker } from "./TeamRolePicker";

export interface TeamSystemsSectionProps {
  teamId: string;
  teamName: string;
  /** People in the team, for the questions that say who loses what. */
  memberCount: number;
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
  teamName,
  memberCount,
  parentType,
  systems,
  callerInTeam,
}) => {
  const authClient = usePluginClient(AuthApi);
  const accessApi = useApi(accessApiRef);
  const { allowed: isAdmin } = accessApi.useAccess(authAccess.teams.manage);
  const [picked, setPicked] = useState<PickedResource | null>(null);
  const [addRole, setAddRole] = useState<TeamRole>("editor");
  const confirm = useConfirm();

  const systemIds = useMemo(() => systems.map((s) => s.objectId), [systems]);
  // Which rows are editable; without the answer (failed) every row stays
  // read-only, the safe fallback (the backend re-checks every write).
  const shareableRead = authClient.listMyAccessibleResources.useGatedQuery(
    { objectType: parentType, resourceIds: systemIds, action: "share" },
    { enabled: !isAdmin && systemIds.length > 0 },
  );
  const shareable = readyData(shareableRead);
  const shareLoading = shareableRead.state === "loading";
  const shareableIds = useMemo(
    () => new Set(shareable?.accessibleIds),
    [shareable],
  );
  const canShare = (id: string): boolean => isAdmin || shareableIds.has(id);

  const writeRole = authClient.writeRelation.useMutation({
    toast: { fail: "Could not change the role" },
  });
  const removeRole = authClient.removeRelation.useMutation({
    toast: { ok: "System removed from the team.", fail: "Could not remove the system" },
  });
  const addSystem = authClient.writeRelation.useMutation({
    toast: { ok: "System added to the team.", fail: "Could not add the system" },
    onSuccess: () => setPicked(null),
  });

  const changeRole = async ({ row, role }: { row: TeamSystemRow; role: TeamRole }) => {
    // Lowering your OWN team can strand you: you could no longer share or change
    // the system, nor restore the role. The question says so.
    const lowers =
      (roleCan({ role: row.role, action: "share" }) &&
        !roleCan({ role, action: "share" })) ||
      (roleCan({ role: row.role, action: "manage" }) &&
        !roleCan({ role, action: "manage" }));
    if (role === row.role) return;
    const confirmed = await confirm.confirmAction({
      action: "changeRole",
      name: `${teamName} on ${row.name}`,
      effect: roleChangeEffect({
        thing: row.name,
        role,
        memberCount,
        locksMeOut: callerInTeam && !isAdmin && lowers,
      }),
    });
    if (!confirmed) return;
    writeRole.mutate({
      objectType: parentType,
      objectId: row.objectId,
      teamId,
      relation: role,
    });
  };

  const removeSystem = async (row: TeamSystemRow) => {
    const confirmed = await confirm.confirmAction({
      action: "remove",
      type: "system",
      name: `${row.name} from ${teamName}`,
      effect: row.deleted
        ? "The system no longer exists, so nobody loses anything."
        : removeAccessEffect({
            attached: true,
            memberCount,
            own: callerInTeam && !isAdmin,
          }),
    });
    if (!confirmed) return;
    removeRole.mutate({ objectType: parentType, objectId: row.objectId, teamId });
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
          <Spinner label="Checking what you can share..." className="text-xs" />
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
                        <DeleteIconButton
                          label="Remove the deleted system from this team"
                          onClick={() => void removeSystem(row)}
                        />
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
                    // Beside the role, a phone cut the name after a few letters.
                    className="min-w-0 flex-1 basis-full text-sm font-medium [overflow-wrap:anywhere] sm:basis-0 sm:truncate"
                    title={row.name}
                  >
                    {row.name}
                  </span>
                  {editable ? (
                    <div className="flex items-center gap-2">
                      <TeamRolePicker
                        value={row.role}
                        onChange={(role) => void changeRole({ row, role })}
                        canShare
                        ariaLabel={`Role of this team on ${row.name}`}
                      />
                      <DeleteIconButton
                        label={`Remove ${row.name} from this team`}
                        onClick={() => void removeSystem(row)}
                      />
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
              noun="system"
              value={picked}
              onValueChange={setPicked}
            />
            <TeamRolePicker
              value={addRole}
              onChange={setAddRole}
              canShare
              ariaLabel="Role for the system you add"
            />
            <Button
              type="button"
              disabled={!picked || addSystem.isPending}
              onClick={() =>
                picked &&
                addSystem.mutate({
                  objectType: parentType,
                  objectId: picked.id,
                  teamId,
                  relation: addRole,
                })
              }
            >
              {addSystem.isPending ? "Adding..." : "Add system"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            The list has the systems you may share. The role also counts for
            everything attached to the system.
          </p>
        </div>
      </CardContent>
    </Card>
  );
};
