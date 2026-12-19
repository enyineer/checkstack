import React from "react";
import { Link } from "react-router";
import { formatDistanceToNow } from "date-fns";
import {
  readyData,
  usePluginClient,
  type SlotContext,
} from "@checkstack/frontend-api";
import { countLabel, resolveRoute } from "@checkstack/common";
import type { SystemTabSectionsSlot } from "@checkstack/catalog-common";
import { AutomationApi, automationRoutes } from "@checkstack/automation-common";
import {
  LoadingSpinner,
  QueryBoundary,
  formatDateTime,
} from "@checkstack/ui";
import {
  ArtifactDataView,
  artifactFiltersToParams,
  artifactTypeLabel,
} from "@checkstack/automation-frontend";
import {
  groupRecordsByAutomation,
  systemRecordsQueryInput,
  type SystemRecordGroup,
} from "./automation-records.logic";

type Props = SlotContext<typeof SystemTabSectionsSlot>;

/** Href of an automation's Artifacts tab, filtered to this system's open records. */
function automationArtifactsHref({
  automationId,
  systemId,
}: {
  automationId: string;
  systemId: string;
}): string {
  const params = artifactFiltersToParams({
    filters: { state: "open", key: systemId },
  });
  return `${resolveRoute(automationRoutes.routes.artifacts, { automationId })}?${params.toString()}`;
}

const RecordGroup: React.FC<{
  group: SystemRecordGroup;
  systemId: string;
  schemaOf: (type: string) => Record<string, unknown> | undefined;
}> = ({ group, systemId, schemaOf }) => (
  <section
    aria-label={group.automationName}
    className="rounded-md border border-border bg-card"
  >
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-3">
      <Link
        to={group.editHref}
        className="text-sm font-semibold text-foreground hover:text-link hover:underline"
      >
        {group.automationName}
      </Link>
      <Link
        to={automationArtifactsHref({ automationId: group.automationId, systemId })}
        className="ml-auto text-xs text-link hover:underline"
      >
        View in Artifacts
      </Link>
    </header>
    <ul className="divide-y divide-border">
      {group.records.map((record) => (
        <li key={record.id} className="flex items-start gap-3 px-4 py-2">
          <details className="min-w-0 flex-1">
            <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="font-medium text-foreground">{record.typeLabel}</span>
              <time
                dateTime={record.createdAt.toISOString()}
                title={formatDateTime(record.createdAt)}
                className="text-xs text-muted-foreground numeric"
              >
                {formatDistanceToNow(record.createdAt, { addSuffix: true })}
              </time>
            </summary>
            <div className="mt-2">
              <ArtifactDataView
                data={record.data}
                schema={schemaOf(record.artifactType)}
              />
            </div>
          </details>
          {/* A link must not live inside <summary> (an interactive element in
              the disclosure's own control); it sits beside the details. */}
          <Link
            to={record.runHref}
            className="shrink-0 text-xs leading-5 text-link hover:underline"
          >
            Open run
          </Link>
        </li>
      ))}
    </ul>
  </section>
);

/**
 * The system hub's "Automation records" section (in the Automations tab): the
 * OPEN artifacts automations keep about this system (the incident a triage
 * automation opened, the Jira issue it filed), grouped by automation. The
 * server returns only artifacts of automations the caller can read, and the
 * section is hidden when there are none.
 */
export const SystemAutomationRecordsSection: React.FC<Props> = ({ system }) => {
  const client = usePluginClient(AutomationApi);
  // Same key as the section's state probe, so the probe costs nothing extra.
  const query = client.listArtifacts.useGatedQuery(
    systemRecordsQueryInput({ systemId: system.id }),
  );
  // Optional: the type labels and schemas fall back to the raw type id.
  const typesData = readyData(client.listArtifactTypes.useGatedQuery());
  const types = React.useMemo(() => typesData?.items ?? [], [typesData]);
  const typeLabel = React.useCallback(
    (type: string) => artifactTypeLabel({ type, types }),
    [types],
  );
  const schemaOf = React.useCallback(
    (type: string) => types.find((candidate) => candidate.qualifiedId === type)?.schema,
    [types],
  );
  return (
    <QueryBoundary
      query={query}
      resource="automation records"
      loading={
        <div className="flex justify-center py-8">
          <LoadingSpinner />
        </div>
      }
    >
      {(data) => (
        <div className="space-y-4" data-testid="system-automation-records">
          {groupRecordsByAutomation({ items: data.items, typeLabel }).map((group) => (
            <RecordGroup
              key={group.automationId}
              group={group}
              systemId={system.id}
              schemaOf={schemaOf}
            />
          ))}
          {data.nextCursor && (
            <p className="text-xs text-muted-foreground">
              Showing the newest {countLabel({ count: data.items.length, singular: "record" })}. Open an
              automation&apos;s Artifacts tab to see all of its records.
            </p>
          )}
        </div>
      )}
    </QueryBoundary>
  );
};
