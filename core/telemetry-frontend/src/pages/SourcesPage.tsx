import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { STATUS_WORD, type LucideIconName, doneText } from "@checkstack/common";
import {
  accessApiRef,
  emptyStateTitle,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  SettingsPageLayout,
  EmptyState,
  DataTable,
  Button,
  Toggle,
  StatusBadge,
  useConfirm,
  DynamicIcon,
  Skeleton,
  timeColumn,
  type ListColumns,
  QueryBoundary,
} from "@checkstack/ui";
import {
  Cable,
  Plus,
  KeyRound,
} from "lucide-react";
import {
  TelemetryApi,
  telemetryAccess,
  telemetryResourceTypes,
  type SourceTypeDescriptor,
  type TelemetrySource,
} from "@checkstack/telemetry-common";
import { indexSourceTypes } from "../lib/sources-section.logic";
import { isPushType, isWebhookType } from "../lib/source-form.logic";
import { deriveSourceHealth } from "../lib/source-health.logic";
import { SourceBindingsSummary } from "../components/SourceBindingsSummary";
import { sourceCreateHref, sourceEditHref } from "../lib/source-editor.logic";
import { RotateSecretDialog } from "../components/RotateSecretDialog";

/**
 * Global Sources page: every telemetry source instance the caller may read,
 * across all streams and signals, in one table. "New source" opens the source
 * editor page with no preset binding, so the multi-signal binding editor drives
 * routing; a row's edit action opens that source in the editor. Per-row management (enable, edit, rotate, delete) is gated on the
 * caller's manage grant for that instance.
 *
 * Read filtering, per-row manage verdicts and query invalidation all mirror the
 * stream-embedded `StreamSourcesSection`; this page is the un-scoped counterpart.
 */
export function SourcesPage() {
  const client = usePluginClient(TelemetryApi);
  const accessApi = useApi(accessApiRef);

  const navigate = useNavigate();
  const [rotateState, setRotateState] = useState<{
    source: TelemetrySource;
    descriptor: SourceTypeDescriptor;
  } | null>(null);
  const confirm = useConfirm();

  const sourcesRead = client.listSources.useGatedQuery({});
  const typesRead = client.listSourceTypes.useGatedQuery({});

  // Ready data only: the QueryBoundary below owns the denied / error ladder.
  const sourcesData = readyData(sourcesRead);
  const typesData = readyData(typesRead);

  const sources = useMemo(() => sourcesData?.sources ?? [], [sourcesData]);
  const sourceTypes = useMemo(() => typesData?.sourceTypes ?? [], [typesData]);
  const typeIndex = useMemo(() => indexSourceTypes(sourceTypes), [sourceTypes]);

  const { allowed: canCreate } = accessApi.useProcedureAccess(
    TelemetryApi.contract.createSource,
  );
  const resourceIds = useMemo(() => sources.map((s) => s.id), [sources]);
  const { canAccess } = accessApi.useResourceAccess({
    accessRule: telemetryAccess.manage,
    objectType: telemetryResourceTypes.source,
    resourceIds,
  });

  const toggleMutation = client.updateSource.useMutation({
    toast: { fail: "Could not update the source" },
  });
  const deleteMutation = client.deleteSource.useMutation({
    toast: { ok: doneText({ thing: "Source", done: "deleted" }), fail: "Could not delete the source" },
  });
  const requestDelete = async (source: TelemetrySource) => {
    const confirmed = await confirm.confirmDelete({
      type: "source",
      name: source.name,
      loses: "Checkstack stops receiving data from it.",
    });
    if (confirmed) deleteMutation.mutate({ id: source.id });
  };

  const createButton = canCreate ? (
    <Button onClick={() => void navigate(sourceCreateHref())}>
      <Plus className="h-4 w-4" />
      New source
    </Button>
  ) : undefined;

  const columns: ListColumns<TelemetrySource> = {
    name: {
      text: (s) => s.name,
      description: (s) => s.description,
      to: (s) =>
        canAccess(s.id) && typeIndex.has(s.sourceTypeId)
          ? sourceEditHref({ sourceId: s.id })
          : undefined,
    },
    status: {
      id: "health",
      sortValue: (s) => s.consecutiveFailures,
      cell: (s) => {
        const health = deriveSourceHealth(s);
        return health.failing ? (
          <span title={health.lastError ?? undefined}>
            <StatusBadge
              status="down"
              size="sm"
              label={`Failing${
                health.consecutiveFailures > 1
                  ? ` (${health.consecutiveFailures})`
                  : ""
              }`}
            />
          </span>
        ) : (
          <StatusBadge status="up" size="sm" label={STATUS_WORD.up} />
        );
      },
    },
    facts: [
      {
        id: "type",
        header: "Type",
        priority: "low",
        card: true,
        width: "12rem",
        sortValue: (s) =>
          typeIndex.get(s.sourceTypeId)?.displayName ?? "Unknown type",
        cell: (s) => {
          const descriptor = typeIndex.get(s.sourceTypeId);
          return (
            <div className="flex items-center gap-2">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-surface-inset text-foreground">
                <DynamicIcon
                  name={
                    (descriptor?.icon as LucideIconName | undefined) ??
                    undefined
                  }
                  className="size-4"
                />
              </span>
              <span className="text-sm text-foreground">
                {descriptor?.displayName ?? "Unknown type"}
              </span>
            </div>
          );
        },
      },
      {
        id: "routing",
        header: "Routing",
        priority: "high",
        card: true,
        width: "14rem",
        cell: (s) => (
          <SourceBindingsSummary
            bindings={s.bindings}
            bindingStreamNames={s.bindingStreamNames}
          />
        ),
      },
      {
        id: "status",
        header: "Enabled",
        priority: "medium",
        card: false,
        width: "7rem",
        sortValue: (s) => (s.enabled ? 1 : 0),
        cell: (s) =>
          canAccess(s.id) ? (
            <Toggle
              ariaLabel={`Enable ${s.name}`}
              checked={s.enabled}
              disabled={toggleMutation.isPending}
              onCheckedChange={(checked) =>
                toggleMutation.mutate({ id: s.id, body: { enabled: checked } })
              }
            />
          ) : (
            <StatusBadge
              status={s.enabled ? "up" : "paused"}
              label={s.enabled ? "On" : "Off"}
            />
          ),
      },
      timeColumn<TelemetrySource>({
        id: "lastRun",
        header: "Last activity",
        priority: "low",
        value: (s) => deriveSourceHealth(s).timeAt,
      }),
    ],
    actions: (s) => {
      const descriptor = typeIndex.get(s.sourceTypeId);
      if (!canAccess(s.id) || !descriptor) return;
      const rotatable = isWebhookType(descriptor) || isPushType(descriptor);
      return {
        primary: { kind: "edit", to: sourceEditHref({ sourceId: s.id }) },
        more: [
          ...(rotatable
            ? [
                {
                  label: isPushType(descriptor)
                    ? "Show or replace token"
                    : "Rotate webhook secret",
                  icon: KeyRound,
                  onClick: () => setRotateState({ source: s, descriptor }),
                },
              ]
            : []),
          { kind: "delete" as const, onClick: () => void requestDelete(s) },
        ],
      };
    },
  };

  return (
    <SettingsPageLayout
      width="table"
      title="Telemetry"
      createAction={
        sources.length === 0 && sourceTypes.length === 0
          ? undefined
          : createButton
      }
    >
      <QueryBoundary
        query={sourcesRead}
        queries={[typesRead]}
        resource="sources"
        loading={
          <div className="space-y-2" aria-busy="true">
          <Skeleton variant="row" />
          <Skeleton variant="row" />
          <Skeleton variant="row" />
        </div>
        }
        isEmpty={() => sources.length === 0}
        empty={({ scope }) => (
        <EmptyState
          icon={<Cable className="h-8 w-8" />}
          title={
            scope === "visible"
              ? emptyStateTitle({ resource: "sources", scope })
              : "Send logs, metrics and traces to Checkstack"
          }
          description="Connect a tool that already collects your logs, metrics or traces, for example OpenTelemetry or Prometheus. Checkstack stores them in streams and links them to your systems."
          steps={
            sourceTypes.length === 0
              ? [
                  "Install a plugin that contributes a telemetry source type.",
                  "Create a source and point it at your system.",
                  "Route each signal it emits into a stream you manage.",
                ]
              : undefined
          }
          actions={sourceTypes.length > 0 ? createButton : undefined}
          ownsCreateAction
        />
        )}
      >
        {() => (
        <DataTable
          noun={{ singular: "source", plural: "sources" }}
          data={sources}
          columns={columns}
          getRowId={(s) => s.id}
          searchable
          defaultSort={{ columnId: "name", direction: "asc" }}
        />
        )}
      </QueryBoundary>

      {rotateState && (
        <RotateSecretDialog
          source={rotateState.source}
          descriptor={rotateState.descriptor}
          open={rotateState !== null}
          onOpenChange={(open) => !open && setRotateState(null)}
        />
      )}
    </SettingsPageLayout>
  );
}
