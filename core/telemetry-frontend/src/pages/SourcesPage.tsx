import { useMemo, useState } from "react";
import { STATUS_WORD } from "@checkstack/common";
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
  formatRelativeTime,
  type DataTableColumn,
  type LucideIconName,
  QueryBoundary,
} from "@checkstack/ui";
import {
  Cable,
  Plus,
  Pencil,
  Trash2,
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
import { AddSourceDialog } from "../components/AddSourceDialog";
import { EditSourceDialog } from "../components/EditSourceDialog";
import { RotateSecretDialog } from "../components/RotateSecretDialog";

/**
 * Global Sources page: every telemetry source instance the caller may read,
 * across all streams and signals, in one table. "Add source" opens the full
 * catalog with no preset binding, so the multi-signal binding editor drives
 * routing. Per-row management (enable, edit, rotate, delete) is gated on the
 * caller's manage grant for that instance.
 *
 * Read filtering, per-row manage verdicts and query invalidation all mirror the
 * stream-embedded `StreamSourcesSection`; this page is the un-scoped counterpart.
 */
export function SourcesPage() {
  const client = usePluginClient(TelemetryApi);
  const accessApi = useApi(accessApiRef);

  const [addOpen, setAddOpen] = useState(false);
  const [editState, setEditState] = useState<{
    source: TelemetrySource;
    descriptor: SourceTypeDescriptor;
  } | null>(null);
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
    toast: { fail: "Failed to update source" },
  });
  const deleteMutation = client.deleteSource.useMutation({
    toast: { ok: "Source deleted", fail: "Failed to delete source" },
  });
  const requestDelete = async (source: TelemetrySource) => {
    const confirmed = await confirm({
      title: "Delete source",
      description: (
        <>
          Delete <strong>{source.name}</strong>? Checkstack will stop ingesting
          telemetry from it. This cannot be undone.
        </>
      ),
      confirmLabel: "Delete source",
      variant: "danger",
    });
    if (confirmed) deleteMutation.mutate({ id: source.id });
  };

  const createButton = canCreate ? (
    <Button onClick={() => setAddOpen(true)}>
      <Plus className="h-4 w-4" />
      Add source
    </Button>
  ) : undefined;

  const columns: DataTableColumn<TelemetrySource>[] = [
    {
      id: "name",
      header: "Name",
      sortValue: (s) => s.name.toLowerCase(),
      searchValue: (s) => s.name,
      cell: (s) => (
        <div className="min-w-0">
          <span className="block font-medium text-foreground">{s.name}</span>
          {s.description && (
            <span className="block text-xs text-muted-foreground line-clamp-1">
              {s.description}
            </span>
          )}
        </div>
      ),
    },
    {
      id: "type",
      header: "Type",
      desktopOnly: true,
      sortValue: (s) =>
        typeIndex.get(s.sourceTypeId)?.displayName ?? s.sourceTypeId,
      cell: (s) => {
        const descriptor = typeIndex.get(s.sourceTypeId);
        return (
          <div className="flex items-center gap-2">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-surface-inset text-foreground">
              <DynamicIcon
                name={
                  (descriptor?.icon as LucideIconName | undefined) ?? undefined
                }
                className="size-4"
              />
            </span>
            <span className="text-sm text-foreground">
              {descriptor?.displayName ?? s.sourceTypeId}
            </span>
          </div>
        );
      },
    },
    {
      id: "routing",
      header: "Routing",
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
      sortValue: (s) => (s.enabled ? 1 : 0),
      cell: (s) =>
        canAccess(s.id) ? (
          <Toggle
            aria-label={`Enable ${s.name}`}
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
    {
      id: "health",
      header: "Health",
      desktopOnly: true,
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
          <span className="text-xs text-muted-foreground">{STATUS_WORD.up}</span>
        );
      },
    },
    {
      id: "lastRun",
      header: "Last run",
      desktopOnly: true,
      sortValue: (s) => (s.lastRunAt ? new Date(s.lastRunAt).getTime() : 0),
      cell: (s) => {
        const health = deriveSourceHealth(s);
        return (
          <span className="text-sm text-muted-foreground tabular-nums">
            {health.timeLabel === "ran" ? "Ran " : "Updated "}
            {formatRelativeTime(health.timeAt)}
          </span>
        );
      },
    },
    {
      id: "actions",
      header: "",
      cell: (s) => {
        const descriptor = typeIndex.get(s.sourceTypeId);
        if (!canAccess(s.id) || !descriptor) return null;
        return (
          <div className="flex items-center justify-end gap-1">
            <Button
              variant="ghost"
              size="sm"
              aria-label="Edit source"
              onClick={() => setEditState({ source: s, descriptor })}
            >
              <Pencil className="size-4" />
            </Button>
            {(isWebhookType(descriptor) || isPushType(descriptor)) && (
              <Button
                variant="ghost"
                size="sm"
                aria-label={
                  isPushType(descriptor)
                    ? "Rotate source token"
                    : "Rotate webhook secret"
                }
                onClick={() => setRotateState({ source: s, descriptor })}
              >
                <KeyRound className="size-4" />
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              aria-label="Delete source"
              onClick={() => void requestDelete(s)}
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <SettingsPageLayout
      title="Telemetry"

      actions={sources.length > 0 ? createButton : undefined}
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
              : "Ingest telemetry from anywhere"
          }
          description="A source pushes, pulls, or receives telemetry from an external system - an OTLP shipper, a Prometheus endpoint, a vendor webhook, a syslog listener - and routes it into your log and metric streams."
          steps={
            sourceTypes.length === 0
              ? [
                  "Install a plugin that contributes a telemetry source type.",
                  "Add a source and point it at your system.",
                  "Route each signal it emits into a stream you manage.",
                ]
              : undefined
          }
          actions={sourceTypes.length > 0 ? createButton : undefined}
        />
        )}
      >
        {() => (
        <DataTable
          data={sources}
          columns={columns}
          getRowId={(s) => s.id}
          searchable
          searchPlaceholder="Search sources..."
          defaultSort={{ columnId: "name", direction: "asc" }}
        />
        )}
      </QueryBoundary>

      <AddSourceDialog
        sourceTypes={sourceTypes}
        open={addOpen}
        onOpenChange={setAddOpen}
      />

      {editState && (
        <EditSourceDialog
          descriptor={editState.descriptor}
          source={editState.source}
          open={editState !== null}
          onOpenChange={(open) => !open && setEditState(null)}
        />
      )}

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
