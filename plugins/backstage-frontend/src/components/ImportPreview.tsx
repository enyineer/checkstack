import React from "react";
import { countLabel } from "@checkstack/common";
import type { usePluginClient } from "@checkstack/frontend-api";
import type {
  BackstageApi,
  BackstageImportPlan,
  BackstageImportPlanEntry,
} from "@checkstack/backstage-common";
import {
  Badge,
  DataTable,
  EmptyState,
  FormError,
  standaloneLinkClass,
  NoValue,
  QueryBoundary,
  type ListColumns,
} from "@checkstack/ui";

import { entityDisplayName } from "../pages/entity-display";

export type BackstageClient = ReturnType<typeof usePluginClient<typeof BackstageApi>>;

interface ImportRow {
  id: string;
  systemName: string;
  change: "new" | "changed" | "gone";
  entry?: BackstageImportPlanEntry;
}

const CHANGE: Record<
  ImportRow["change"],
  { label: string; variant: "default" | "secondary" | "outline" }
> = {
  new: { label: "New", variant: "default" },
  changed: { label: "Changed", variant: "secondary" },
  gone: { label: "No longer in Backstage", variant: "outline" },
};

const columns: ListColumns<ImportRow> = {
  status: {
    width: "11rem",
    cell: ({ change }) => (
      <Badge variant={CHANGE[change].variant}>{CHANGE[change].label}</Badge>
    ),
    sortValue: ({ change }) => CHANGE[change].label,
  },
  name: { text: ({ systemName }) => systemName },
  facts: [
    {
      id: "component",
      header: "Backstage component",
      priority: "high",
      card: true,
      width: "14rem",
      searchValue: ({ entry }) => entry?.entityRef ?? "",
      cell: ({ entry }) => {
        if (entry === undefined) return <NoValue ariaLabel="Removed from Backstage" />;
        const name = entityDisplayName({ entityRef: entry.entityRef });
        return entry.sourceUrl ? (
          <a
            href={entry.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className={standaloneLinkClass}
            title={entry.entityRef}
          >
            {name}
          </a>
        ) : (
          <span title={entry.entityRef}>{name}</span>
        );
      },
    },
  ],
};

/** What the next import would change, read from Backstage right now. */
export function ImportPreview({
  client,
  providerId,
}: {
  client: BackstageClient;
  providerId: string;
}): React.ReactElement {
  const preview = client.previewImport.useGatedQuery({ providerId });
  return (
    <QueryBoundary query={preview} resource="the import preview">
      {(result) =>
        !result.ok || result.plan === null ? (
          <FormError>
            {`Could not read the Backstage catalog. ${result.error ?? ""}`.trim()}
          </FormError>
        ) : (
          <ImportPlan plan={result.plan} />
        )
      }
    </QueryBoundary>
  );
}

function ImportPlan({ plan }: { plan: BackstageImportPlan }): React.ReactElement {
  const rows: ImportRow[] = [
    ...plan.create.map((entry) => ({
      id: entry.entityRef,
      systemName: entry.systemName,
      change: "new" as const,
      entry,
    })),
    ...plan.update.map((entry) => ({
      id: entry.entityRef,
      systemName: entry.systemName,
      change: "changed" as const,
      entry,
    })),
    ...plan.orphan.map((system) => ({
      id: system.systemKey,
      systemName: system.systemName,
      change: "gone" as const,
    })),
  ];
  const same = countLabel({ count: plan.unchangedCount, singular: "system" });
  if (rows.length === 0) {
    return plan.unchangedCount === 0 ? (
      <EmptyState
        embedded
        title="Nothing to import"
        description="No Backstage component is marked for import. Add the annotation checkstack.dev/import to a component, and check which namespaces and kinds the provider imports."
      />
    ) : (
      <EmptyState
        embedded
        title="Everything is up to date"
        description={`${same} from Backstage, and nothing changed since the last sync.`}
      />
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">
        {plan.unchangedCount === 0 ? plan.summary : `${plan.summary}, ${plan.unchangedCount} unchanged`}
      </p>
      <DataTable
        surface={false}
        noun={{ singular: "system", plural: "systems" }}
        data={rows}
        columns={columns}
        getRowId={({ id }) => id}
      />
    </div>
  );
}
