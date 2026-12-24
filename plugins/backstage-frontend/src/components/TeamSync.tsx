import React, { useState } from "react";
import { countLabel, userFacingErrorText } from "@checkstack/common";
import type {
  TeamSyncApplyResult,
  TeamSyncPlanEntry,
  TeamSyncPreview,
} from "@checkstack/backstage-common";
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  NoValue,
  useConfirm,
  type ListColumns,
} from "@checkstack/ui";

import { entityDisplayName } from "../pages/entity-display";
import type { BackstageClient } from "./ImportPreview";
import { StatusLine, type SectionStatus } from "./StatusLine";

const TEAM_SOURCE: Record<TeamSyncPlanEntry["mappingSource"], string> = {
  map: "Chosen in the provider",
  name: "Same name",
  fallback: "Team for everything else",
  new: "New team",
};

function changeOf(entry: TeamSyncPlanEntry): { label: string; variant: "default" | "secondary" | "outline" } {
  if (entry.action === "create") return { label: "New", variant: "default" };
  return entry.addMembers.length + entry.removeMembers.length > 0
    ? { label: "Changed", variant: "secondary" }
    : { label: "Up to date", variant: "outline" };
}

const count = (value: number) => (value === 0 ? <NoValue word="None" /> : value);

const columns: ListColumns<TeamSyncPlanEntry> = {
  status: {
    width: "8rem",
    cell: (entry) => <Badge variant={changeOf(entry).variant}>{changeOf(entry).label}</Badge>,
    sortValue: (entry) => changeOf(entry).label,
  },
  name: {
    text: ({ teamName }) => teamName,
    description: ({ groupRef }) => (
      <span title={groupRef}>Backstage group {entityDisplayName({ entityRef: groupRef })}</span>
    ),
    searchValue: ({ groupRef }) => groupRef,
  },
  facts: [
    {
      id: "add",
      header: "Members to add",
      priority: "high",
      card: true,
      numeric: true,
      sortValue: ({ addMembers }) => addMembers.length,
      cell: ({ addMembers }) => count(addMembers.length),
    },
    {
      id: "remove",
      header: "Members to remove",
      priority: "high",
      card: true,
      numeric: true,
      sortValue: ({ removeMembers }) => removeMembers.length,
      cell: ({ removeMembers }) => count(removeMembers.length),
    },
    {
      id: "noAccount",
      header: "Without an account",
      priority: "medium",
      card: true,
      numeric: true,
      sortValue: ({ unresolvedMembers }) => unresolvedMembers.length,
      cell: ({ unresolvedMembers }) => count(unresolvedMembers.length),
    },
    {
      id: "source",
      header: "Why this team",
      priority: "low",
      card: false,
      width: "12rem",
      cell: ({ mappingSource }) => (
        <span className="text-muted-foreground">{TEAM_SOURCE[mappingSource]}</span>
      ),
    },
  ],
};

/** "Team sync applied: 1 team created, 2 updated, 3 members added, 1 removed." */
function appliedText(result: TeamSyncApplyResult): string {
  const parts = [
    `${countLabel({ count: result.created, singular: "team" })} created`,
    `${result.updated} updated`,
    `${countLabel({ count: result.added, singular: "member" })} added`,
    `${result.removed} removed`,
  ];
  return `Team sync applied: ${parts.join(", ")}.`;
}

/** What the confirm dialog says will happen, from the plan on the screen. */
function planEffect({ teams }: TeamSyncPreview): string {
  const total = (list: (entry: TeamSyncPlanEntry) => readonly string[]) =>
    teams.reduce((sum, entry) => sum + list(entry).length, 0);
  const created = teams.filter(({ action }) => action === "create").length;
  const updated = teams.filter((entry) => changeOf(entry).label === "Changed").length;
  return [
    `Creates ${countLabel({ count: created, singular: "team" })} and changes ${updated}:`,
    `${countLabel({ count: total((entry) => entry.addMembers), singular: "member" })} added,`,
    `${total((entry) => entry.removeMembers)} removed.`,
    "Members you added by hand stay.",
  ].join(" ");
}

/**
 * Preview the team sync, then apply exactly that preview: the apply call names
 * the preview, and the server refuses it when the teams changed in between.
 * Mount it with the provider as `key`, so another provider starts empty.
 */
export function TeamSync({
  client,
  providerId,
}: {
  client: BackstageClient;
  providerId: string;
}): React.ReactElement {
  const confirm = useConfirm();
  const [plan, setPlan] = useState<TeamSyncPreview | null>(null);
  const [status, setStatus] = useState<SectionStatus>(null);
  const preview = client.previewTeamSync.useMutation();
  const apply = client.applyTeamSync.useMutation();
  const busy = preview.isPending || apply.isPending;

  const runPreview = async () => {
    setStatus(null);
    setPlan(null);
    try {
      setPlan(await preview.mutateAsync({ providerId }));
    } catch (error) {
      setStatus({
        kind: "error",
        text: `Could not preview the team sync. ${userFacingErrorText({ error })}`,
      });
    }
  };
  const runApply = async (shown: TeamSyncPreview) => {
    const ok = await confirm.confirmAction({
      action: "apply",
      type: "team sync",
      name: "the team sync",
      effect: planEffect(shown),
    });
    if (!ok) return;
    setStatus(null);
    try {
      const result = await apply.mutateAsync({ providerId, previewId: shown.previewId });
      setStatus({ kind: "ok", text: appliedText(result) });
    } catch (error) {
      setStatus({
        kind: "error",
        text: `Could not apply the team sync. ${userFacingErrorText({ error })}`,
      });
    }
    // Applied or refused: what is on the screen is no longer the next step.
    setPlan(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => void runPreview()}>
          Preview team sync
        </Button>
        <Button
          size="sm"
          disabled={busy || plan === null || plan.teams.length === 0}
          onClick={() => plan !== null && void runApply(plan)}
        >
          Apply team sync
        </Button>
      </div>
      <StatusLine status={status} />
      {plan !== null && <TeamSyncPlanView plan={plan} />}
    </div>
  );
}

function TeamSyncPlanView({ plan }: { plan: TeamSyncPreview }): React.ReactElement {
  const withoutAccount = plan.teams.flatMap((entry) =>
    entry.unresolvedMembers.map((userRef) => ({ teamName: entry.teamName, userRef })),
  );
  return (
    <div className="space-y-4">
      {plan.teams.length === 0 ? (
        <EmptyState
          embedded
          title="No groups to sync"
          description="No Backstage group owns a component, or none of them has a team to go to."
        />
      ) : (
        <div className="space-y-3">
          <p className="text-sm font-medium">{plan.summary}</p>
          <DataTable
            surface={false}
            noun={{ singular: "team", plural: "teams" }}
            data={plan.teams}
            columns={columns}
            getRowId={({ groupRef }) => groupRef}
          />
        </div>
      )}
      {withoutAccount.length > 0 && (
        <div className="space-y-1">
          <h3 className="text-sm font-medium">People without an account</h3>
          <p className="text-sm text-muted-foreground">
            They are skipped for now. Once they sign in to Checkstack, the next sync adds them.
          </p>
          <ul className="space-y-1 text-sm">
            {withoutAccount.map(({ teamName, userRef }) => (
              <li key={`${teamName}-${userRef}`} title={userRef} className="break-words">
                {entityDisplayName({ entityRef: userRef })}
                <span className="text-muted-foreground"> in {teamName}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {plan.orphanTeams.length > 0 && (
        <p className="text-sm text-muted-foreground">
          No longer in Backstage: {plan.orphanTeams.map(({ name }) => name).join(", ")}. The sync
          keeps these teams. Delete them yourself if nobody needs them.
        </p>
      )}
    </div>
  );
}
