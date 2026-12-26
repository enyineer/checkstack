import React, { useState } from "react";
import {
  Button,
  FormError,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  QueryErrorState,
  Spinner,
  Subheading,
  DeleteIconButton,
  useConfirm,
} from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import { userFacingErrorText, type TeamRole } from "@checkstack/common";
import { Badge } from "@checkstack/ui";
import { teamRoleLabel } from "../lib/team-roles.logic";
import { grantName, lowerLabel } from "../lib/grant-label.logic";
import { removeAccessEffect, roleChangeEffect } from "../lib/access-questions.logic";
import { ResourcePickerCombobox, type PickedResource } from "./ResourcePickerCombobox";
import { TeamRolePicker } from "./TeamRolePicker";
import { useKindGroups } from "./kind-groups";

interface Grant {
  resourceType: string;
  resourceId: string;
  role: string;
}

export interface TeamResourceGrantsEditorProps {
  teamId: string;
  teamName: string;
  /** People in the team, for the questions that say who loses what. */
  memberCount: number;
  /** Whether the current user may change grants (server enforces too). */
  canManage: boolean;
  /**
   * Resource types shown elsewhere on the page (the systems the team looks
   * after). Their grants are left out here, and they are not offered in the
   * "add" type list.
   */
  excludeTypes?: readonly string[];
}

/**
 * Per-resource-type group: resolves the opaque grant ids to display names (one
 * query per type, so the parent can render one group per type without a
 * hooks-in-loop), then renders each grant by name with editable level + revoke.
 */
const GrantTypeGroup: React.FC<{
  teamId: string;
  teamName: string;
  memberCount: number;
  resourceType: string;
  label: string;
  grants: Grant[];
  canManage: boolean;
  onChanged: () => void;
}> = ({ teamId, teamName, memberCount, resourceType, label, grants, canManage, onChanged }) => {
  const authClient = usePluginClient(AuthApi);
  const confirm = useConfirm();

  // Names only label the rows (a neutral fallback: the ids).
  const nameData = readyData(
    authClient.resolveResourceNames.useGatedQuery({
      resourceType,
      resourceIds: grants.map((g) => g.resourceId),
    }),
  );
  const names = nameData?.names ?? {};
  const missing = new Set(nameData?.missing);

  const setAccess = authClient.writeRelation.useMutation({
    onSuccess: onChanged,
  });
  const removeAccess = authClient.removeRelation.useMutation({
    onSuccess: onChanged,
  });
  // A failed change or revoke is shown under the group (never toast-only).
  const failedChange = setAccess.error ?? removeAccess.error;
  const changeError = failedChange
    ? userFacingErrorText({ error: failedChange, fallback: "Could not change what the team can do." })
    : undefined;

  const nameFor = (id: string) =>
    grantName({
      objectId: id,
      names,
      missing,
      loaded: nameData !== undefined,
      // The group heading is the type's singular label, e.g. "Incident".
      typeLabel: label,
    }).text;

  const changeRole = async ({ grant, role }: { grant: Grant; role: TeamRole }) => {
    if (role === grant.role) return;
    const thing = nameFor(grant.resourceId);
    const confirmed = await confirm.confirmAction({
      action: "changeRole",
      name: `${teamName} on ${thing}`,
      effect: roleChangeEffect({ thing, role, memberCount, locksMeOut: false }),
    });
    if (!confirmed) return;
    setAccess.mutate({
      objectType: resourceType,
      objectId: grant.resourceId,
      teamId,
      relation: role,
    });
  };

  const remove = async (grant: Grant) => {
    const confirmed = await confirm.confirmAction({
      action: "remove",
      type: lowerLabel({ label }),
      name: `${nameFor(grant.resourceId)} from ${teamName}`,
      effect: removeAccessEffect({ memberCount, own: false }),
    });
    if (!confirmed) return;
    removeAccess.mutate({ objectType: resourceType, objectId: grant.resourceId, teamId });
  };

  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="space-y-1">
        {grants
          .toSorted((a, b) => nameFor(a.resourceId).localeCompare(nameFor(b.resourceId)))
          .map((g) => (
            <div
              key={g.resourceId}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface-inset p-2 text-sm"
            >
              <span className="min-w-0 flex-1 basis-full [overflow-wrap:anywhere] sm:basis-0 sm:truncate" title={nameFor(g.resourceId)}>
                {nameFor(g.resourceId)}
              </span>
              {canManage ? (
                <div className="flex items-center gap-2">
                  <TeamRolePicker
                    value={g.role}
                    onChange={(role) => void changeRole({ grant: g, role })}
                    canShare
                    ariaLabel={`Role on ${nameFor(g.resourceId)}`}
                  />
                  <DeleteIconButton
                    label={`Remove ${nameFor(g.resourceId)} from this team`}
                    onClick={() => void remove(g)}
                  />
                </div>
              ) : (
                <Badge variant="secondary">{teamRoleLabel({ role: g.role })}</Badge>
              )}
            </div>
          ))}
      </div>
      <FormError>{changeError}</FormError>
    </div>
  );
};

/**
 * What a team can change besides its systems, by name and grouped by kind. An
 * administrator (`auth.teams.manage`) changes a role, removes a thing or adds
 * one; everyone else sees the list.
 */
export const TeamResourceGrantsEditor: React.FC<
  TeamResourceGrantsEditorProps
> = ({ teamId, teamName, memberCount, canManage, excludeTypes = [] }) => {
  const authClient = usePluginClient(AuthApi);
  const [addType, setAddType] = useState<string>("");
  const [picked, setPicked] = useState<PickedResource | null>(null);
  const [addRole, setAddRole] = useState<TeamRole>("editor");

  const grantsRead = authClient.listSubjectRelations.useGatedQuery({ teamId });
  const { refetch } = grantsRead;
  // Kinds only label groups and fill the type picker (neutral fallback).
  const kindsData = readyData(authClient.getResourceKinds.useGatedQuery({}));
  // Grantable kinds grouped under their owning plugin (hooks run before any early return).
  const kindGroups = useKindGroups({
    kinds: React.useMemo(
      () => (kindsData?.kinds ?? []).filter((k) => !excludeTypes.includes(k.resourceType)),
      [kindsData, excludeTypes],
    ),
  });

  const addGrant = authClient.writeRelation.useMutation({
    toast: { ok: "Added to the team." },
    onSuccess: () => setPicked(null),
  });
  const addError = addGrant.error
    ? userFacingErrorText({ error: addGrant.error, fallback: "Could not add it to the team." })
    : undefined;

  const header = (
    <Subheading headingLevel={4}>Other things this team can change</Subheading>
  );

  // A caller who may not read the team's grants sees no section.
  if (grantsRead.state === "denied") return null;
  if (grantsRead.state === "error") {
    return (
      <div className="space-y-2 border-t pt-4">
        {header}
        <QueryErrorState
          compact
          error={grantsRead.error}
          resource="what this team can change"
          onRetry={() => void refetch()}
        />
      </div>
    );
  }
  if (grantsRead.state !== "ready") {
    return (
      <div className="space-y-2 border-t pt-4">
        {header}
        <Spinner label="Loading..." />
      </div>
    );
  }

  // Map the relation tuples to the local Grant shape the group rows render.
  // Grants on the types listed in `excludeTypes` (the team's systems) have their
  // own section above and are not repeated here.
  const excluded = new Set(excludeTypes);
  const grants: Grant[] = grantsRead.data.grants
    .filter((g) => !excluded.has(g.objectType))
    .map((g) => ({
      resourceType: g.objectType,
      resourceId: g.objectId,
      role: g.relation,
    }));
  const kinds = kindsData?.kinds ?? [];
  const labelByType = new Map(kinds.map((k) => [k.resourceType, k.label]));
  // Never a raw type id: a kind no plugin declares has a neutral heading.
  const labelFor = (t: string) => labelByType.get(t) ?? "Other things";

  const groups = new Map<string, Grant[]>();
  for (const g of grants) {
    const list = groups.get(g.resourceType) ?? [];
    list.push(g);
    groups.set(g.resourceType, list);
  }
  const groupRows = [...groups.entries()].toSorted(([a], [b]) =>
    a.localeCompare(b),
  );

  const excludeIdsForAddType = grants
    .filter((g) => g.resourceType === addType)
    .map((g) => g.resourceId);

  return (
    <div className="space-y-3 border-t pt-4">
      {header}

      {groupRows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing yet.</p>
      ) : (
        <div className="space-y-3">
          {groupRows.map(([resourceType, typeGrants]) => (
            <GrantTypeGroup
              key={resourceType}
              teamId={teamId}
              teamName={teamName}
              memberCount={memberCount}
              resourceType={resourceType}
              label={labelFor(resourceType)}
              grants={typeGrants}
              canManage={canManage}
              onChanged={() => void refetch()}
            />
          ))}
        </div>
      )}

      {canManage && (
        <div className="space-y-2 rounded-md border border-dashed bg-card p-2">
          <p className="text-xs font-medium">Give this team access to something else</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Select
              value={addType}
              onValueChange={(next) => {
                setAddType(next);
                setPicked(null);
              }}
            >
              <SelectTrigger className="sm:w-44" aria-label="What kind of thing">
                <SelectValue placeholder="Choose a kind" />
              </SelectTrigger>
              <SelectContent>
                {kindGroups.map((group) => (
                  <SelectGroup key={group.ownerId}>
                    <SelectLabel>{group.name}</SelectLabel>
                    {group.kinds.map((k) => (
                      <SelectItem key={k.resourceType} value={k.resourceType}>
                        {k.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
            <ResourcePickerCombobox
              resourceType={addType}
              excludeIds={excludeIdsForAddType}
              disabled={!addType || addGrant.isPending}
              noun={lowerLabel({ label: labelByType.get(addType) ?? "thing" })}
              value={picked}
              onValueChange={setPicked}
            />
          </div>
          <TeamRolePicker
            value={addRole}
            onChange={setAddRole}
            canShare
            ariaLabel="Role for what you add"
            showSummary
          />
          <FormError>{addError}</FormError>
          <Button
            type="button"
            disabled={!picked || addGrant.isPending}
            onClick={() =>
              picked &&
              addGrant.mutate({
                objectType: addType,
                objectId: picked.id,
                teamId,
                relation: addRole,
              })
            }
          >
            {addGrant.isPending ? "Adding..." : "Add to team"}
          </Button>
        </div>
      )}
    </div>
  );
};
