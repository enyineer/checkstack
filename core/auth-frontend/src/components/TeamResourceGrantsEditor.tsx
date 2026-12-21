import React, { useState } from "react";
import {
  Label,
  LoadingSpinner,
  Button,
  FormError,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";
import { ShieldCheck, AlertCircle, Trash} from "lucide-react";
import { readyData, unknownDefinitionLabel, usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import { extractErrorMessage, type TeamRole } from "@checkstack/common";
import { Badge } from "@checkstack/ui";
import { teamRoleLabel } from "../lib/team-roles.logic";
import { grantName } from "../lib/grant-label.logic";
import { ResourcePickerCombobox } from "./ResourcePickerCombobox";
import { TeamRolePicker } from "./TeamRolePicker";
import { useKindGroups } from "./kind-groups";

interface Grant {
  resourceType: string;
  resourceId: string;
  role: string;
}

export interface TeamResourceGrantsEditorProps {
  teamId: string;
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
  resourceType: string;
  label: string;
  grants: Grant[];
  canManage: boolean;
  onChanged: () => void;
}> = ({ teamId, resourceType, label, grants, canManage, onChanged }) => {
  const authClient = usePluginClient(AuthApi);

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
    ? extractErrorMessage(failedChange, "Could not change this access.")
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

  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="space-y-1">
        {grants
          .toSorted((a, b) => nameFor(a.resourceId).localeCompare(nameFor(b.resourceId)))
          .map((g) => (
            <div
              key={g.resourceId}
              className="flex items-center justify-between gap-2 rounded-md bg-surface-inset p-2 text-sm"
            >
              <span className="min-w-0 flex-1 truncate" title={nameFor(g.resourceId)}>
                {nameFor(g.resourceId)}
              </span>
              {canManage ? (
                <div className="flex items-center gap-2">
                  <TeamRolePicker
                    value={g.role}
                    onChange={(role) =>
                      setAccess.mutate({
                        objectType: resourceType,
                        objectId: g.resourceId,
                        teamId,
                        relation: role,
                      })
                    }
                    canShare
                    ariaLabel={`Role on ${nameFor(g.resourceId)}`}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      removeAccess.mutate({
                        objectType: resourceType,
                        objectId: g.resourceId,
                        teamId,
                      })
                    }
                    aria-label={`Revoke access to ${nameFor(g.resourceId)}`}
                  >
                    <Trash className="h-4 w-4 text-destructive" />
                  </Button>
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
 * Editable view of a team's resource grants, shown on the Teams page. Lists
 * grants BY NAME (resolved cross-plugin) grouped by type; an admin can change a
 * grant's level, revoke it, or add a new one via a resource picker. Granting is
 * gated on `auth.teams.manage` (admin); non-admins see a read-only list.
 */
export const TeamResourceGrantsEditor: React.FC<
  TeamResourceGrantsEditorProps
> = ({ teamId, canManage, excludeTypes = [] }) => {
  const authClient = usePluginClient(AuthApi);
  const [addType, setAddType] = useState<string>("");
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
    toast: { ok: "Access granted" },
  });
  const addError = addGrant.error
    ? extractErrorMessage(addGrant.error, "Could not grant access.")
    : undefined;

  const header = (
    <Label className="flex items-center gap-1.5">
      <ShieldCheck className="h-3.5 w-3.5" />
      Other access
    </Label>
  );

  // A caller who may not read the team's grants sees no section.
  if (grantsRead.state === "denied") return null;
  if (grantsRead.state === "error") {
    return (
      <div className="space-y-2 border-t pt-4">
        {header}
        <div className="flex items-center gap-2 text-sm text-destructive">
          <AlertCircle className="h-4 w-4" /> Couldn&apos;t load access.
        </div>
      </div>
    );
  }
  if (grantsRead.state !== "ready") {
    return (
      <div className="space-y-2 border-t pt-4">
        {header}
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoadingSpinner /> Loading access...
        </div>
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
  // Never a raw type id: a type no plugin declares a kind for is "Unknown
  // resource type" (and a neutral "Resources" while the kinds still load).
  const labelFor = (t: string) =>
    labelByType.get(t) ??
    (kindsData ? unknownDefinitionLabel({ noun: "resource type" }) : "Resources");

  const groups = new Map<string, Grant[]>();
  for (const g of grants) {
    const list = groups.get(g.resourceType) ?? [];
    list.push(g);
    groups.set(g.resourceType, list);
  }
  const groupRows = [...groups.entries()].toSorted(([a], [b]) =>
    a.localeCompare(b),
  );

  // Resource types you can grant: every team-scopable kind that has a resolver
  // is implicitly supported; we offer all kinds and let the picker come up empty
  // for types without a resolver.

  const excludeIdsForAddType = grants
    .filter((g) => g.resourceType === addType)
    .map((g) => g.resourceId);

  return (
    <div className="space-y-3 border-t pt-4">
      {header}

      {groupRows.length === 0 ? (
        <p className="text-sm italic text-muted-foreground">
          This team has no direct grants on other objects.
          {canManage ? " Add one below." : ""}
        </p>
      ) : (
        <div className="space-y-3">
          {groupRows.map(([resourceType, typeGrants]) => (
            <GrantTypeGroup
              key={resourceType}
              teamId={teamId}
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
          <p className="text-xs font-medium">Grant access to a resource</p>
          <div className="flex gap-2">
            <Select value={addType} onValueChange={setAddType}>
              <SelectTrigger className="w-44" aria-label="Resource type">
                <SelectValue placeholder="Resource type" />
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
              onSelect={(resource) =>
                addGrant.mutate({
                  objectType: addType,
                  objectId: resource.id,
                  teamId,
                  relation: addRole,
                })
              }
            />
          </div>
          <TeamRolePicker
            value={addRole}
            onChange={setAddRole}
            canShare
            ariaLabel="Role for the new grant"
            showSummary
          />
          <FormError>{addError}</FormError>
          <p className="text-[11px] text-muted-foreground">
            Pick a type, then search for the object, then the role the team
            holds on it. Use this for things that are not attached to a system
            (automations, dashboards without a system, secrets). Anyone who can
            already read it still can.
          </p>
        </div>
      )}
    </div>
  );
};
