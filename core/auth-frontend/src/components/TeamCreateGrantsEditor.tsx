import React, { useState } from "react";
import { CHANGES_SAVED, userFacingErrorText } from "@checkstack/common";
import {
  FormError,
  QueryErrorState,
  SettingsSaveBar,
  Spinner,
  Subheading,
  Toggle,
  useToast,
} from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import { useKindGroups } from "./kind-groups";
import { createGrantChanges } from "./create-grants.logic";

export interface TeamCreateGrantsEditorProps {
  teamId: string;
  /** Whether the current user may change this (the server enforces it too). */
  canManage: boolean;
}

/**
 * What the members of a team may create, and then own as a team. A team that
 * may not create a kind leaves it to people whose role allows it. Nothing
 * changes before "Save changes".
 *
 * Incidents and maintenances are not listed: they follow the team's role on a
 * system, in the "Systems this team looks after" section.
 */
export const TeamCreateGrantsEditor: React.FC<TeamCreateGrantsEditorProps> = ({
  teamId,
  canManage,
}) => {
  const authClient = usePluginClient(AuthApi);
  const toast = useToast();
  // `undefined` while nothing was changed: the page then shows what is stored.
  const [draft, setDraft] = useState<ReadonlySet<string>>();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>();

  const kindsRead = authClient.getResourceKinds.useGatedQuery({});
  const grantsRead = authClient.listTeamCreateGrants.useGatedQuery({ teamId });
  const setGrant = authClient.setCreateGrant.useMutation();

  const createCapable = React.useMemo(
    () => (kindsRead.state === "ready" ? kindsRead.data.kinds.filter((k) => k.createCapable) : []),
    [kindsRead],
  );
  const kindGroups = useKindGroups({ kinds: createCapable });

  // A caller who may not read this sees no section at all.
  if (kindsRead.state === "denied" || grantsRead.state === "denied") return null;

  const header = (
    <Subheading headingLevel={4}>What members may create</Subheading>
  );
  const failed = [kindsRead, grantsRead].find((read) => read.state === "error");
  if (failed) {
    return (
      <div className="space-y-2 border-t pt-4">
        {header}
        <QueryErrorState
          compact
          error={failed.state === "error" ? failed.error : undefined}
          resource="what members may create"
          onRetry={() => void failed.refetch()}
        />
      </div>
    );
  }
  if (kindsRead.state !== "ready" || grantsRead.state !== "ready") {
    return (
      <div className="space-y-2 border-t pt-4">
        {header}
        <Spinner label="Loading..." />
      </div>
    );
  }

  const stored = grantsRead.data.resourceTypes;
  const allowed = draft ?? new Set(stored);
  const changes = createGrantChanges({ stored, allowed });

  const save = async () => {
    setSaving(true);
    setSaveError(undefined);
    try {
      for (const change of changes) {
        await setGrant.mutateAsync({ ...change, teamId });
      }
      await grantsRead.refetch();
      setDraft(undefined);
      toast.success(CHANGES_SAVED);
    } catch (error) {
      setSaveError(userFacingErrorText({ error: error, fallback: "Could not save the changes." }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3 border-t pt-4">
      {header}
      <p className="text-xs text-muted-foreground">
        What a member creates belongs to the team. Incidents and maintenances
        follow the team&apos;s systems instead.
        {canManage ? "" : " Only an administrator can change this."}
      </p>
      <div className="space-y-3">
        {kindGroups.map((group) => (
          <div key={group.ownerId} className="space-y-1.5" role="group" aria-label={group.name}>
            <p className="text-xs font-medium text-muted-foreground">{group.name}</p>
            {group.kinds.map((kind) => (
              <div
                key={kind.resourceType}
                className="flex items-center justify-between gap-2 text-sm"
              >
                <span className="min-w-0">{kind.labelPlural}</span>
                <Toggle
                  checked={allowed.has(kind.resourceType)}
                  disabled={!canManage || saving}
                  onCheckedChange={(on) => {
                    const next = new Set(allowed);
                    if (on) next.add(kind.resourceType);
                    else next.delete(kind.resourceType);
                    setDraft(next);
                  }}
                  ariaLabel={`Members may create ${kind.labelPlural}`}
                />
              </div>
            ))}
          </div>
        ))}
      </div>
      <FormError>{saveError}</FormError>
      {canManage && (
        <SettingsSaveBar
          sticky={false}
          dirty={changes.length > 0}
          pending={saving}
          onSave={() => void save()}
          onDiscard={() => setDraft(undefined)}
        />
      )}
    </div>
  );
};
