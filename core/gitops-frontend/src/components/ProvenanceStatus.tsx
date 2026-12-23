import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import type { StatusOrNeutral } from "@checkstack/common";
import {
  GitOpsApi,
  gitopsAccess,
  provenanceStatusToKind,
} from "@checkstack/gitops-common";
import type { Provenance } from "@checkstack/gitops-common";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardHeaderRow,
  CardTitle,
  cn,
  EmptyState,
  KpiValue,
  QueryErrorState,
  StatusBadge,
  useConfirm,
  usePerformance,
  FormError,
  Panel,
  Spinner,
} from "@checkstack/ui";
import { useEffect, useState } from "react";
import {
  entityDisplayName,
  kindLabel,
  provenanceStatusLabel,
} from "./gitopsDisplay.logic";
import { computePagerState, offsetAfterEmptyPage } from "./listPager.logic";
import { CheckCircle, AlertTriangle, XCircle, Trash, X } from "lucide-react";

/**
 * A single number-led summary tile for the Sync Status grid: a hero count with
 * a status-coloured label. A zero count reads as neutral so non-zero
 * error/orphan counts stand out. Status is carried by the glyph + label, never
 * colour alone.
 */
const SummaryStat = ({
  count,
  label,
  status,
  animate,
}: {
  count: number;
  label: string;
  status: StatusOrNeutral;
  animate: boolean;
}) => {
  const isZero = count === 0;
  return (
    <div
      className={cn(
        "rounded-lg border border-border bg-card p-[var(--d-pad)]",
        animate && "animate-in fade-in duration-300",
      )}
    >
      <KpiValue value={count} size="card" />
      <div className="mt-2">
        <StatusBadge status={isZero ? "neutral" : status} label={label} size="sm" />
      </div>
    </div>
  );
};

const SYNCED_PAGE_SIZE = 50;

/** Previous/Next footer shared by the synced, error and orphaned lists. */
const ListPager = ({
  offset,
  shown,
  total,
  onOffsetChange,
}: {
  offset: number;
  shown: number;
  total: number;
  onOffsetChange: (offset: number) => void;
}) => {
  const pager = computePagerState({
    offset,
    shown,
    total,
    pageSize: SYNCED_PAGE_SIZE,
  });
  if (!pager.visible) return <></>;
  return (
    <div className="flex items-center justify-between mt-3 text-xs text-muted-foreground">
      <span>{pager.label}</span>
      <div className="flex gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={!pager.canPrevious}
          onClick={() => onOffsetChange(pager.previousOffset)}
        >
          Previous
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={!pager.canNext}
          onClick={() => onOffsetChange(pager.nextOffset)}
        >
          Next
        </Button>
      </div>
    </div>
  );
};

export const ProvenanceStatus = () => {
  const client = usePluginClient(GitOpsApi);
  const accessApi = useApi(accessApiRef);

  const { isLowPower } = usePerformance();

  const { allowed: canManage } = accessApi.useAccess(gitopsAccess.provider.manage);

  const confirm = useConfirm();

  const [syncedOffset, setSyncedOffset] = useState(0);
  const [errorOffset, setErrorOffset] = useState(0);
  const [orphanedOffset, setOrphanedOffset] = useState(0);
  const syncedRead = client.listProvenance.useGatedQuery({
    status: "synced",
    limit: SYNCED_PAGE_SIZE,
    offset: syncedOffset,
  });
  const errorRead = client.listProvenance.useGatedQuery({
    status: "error",
    limit: SYNCED_PAGE_SIZE,
    offset: errorOffset,
  });
  const orphanedRead = client.listProvenance.useGatedQuery({
    status: "orphaned",
    limit: SYNCED_PAGE_SIZE,
    offset: orphanedOffset,
  });
  // Ready data only: a failed or denied read returns before anything renders
  // (below), so "0 errors" / "Nothing synced" never stands in for a failure.
  const syncedPage = readyData(syncedRead);
  const errorPage = readyData(errorRead);
  const orphanedPage = readyData(orphanedRead);
  const isLoading = syncedRead.state === "loading";
  const refetch = () => {
    void syncedRead.refetch();
    void errorRead.refetch();
    void orphanedRead.refetch();
  };

  const confirmDeleteMutation = client.confirmOrphanDeletion.useMutation({
    toast: { ok: "Orphan deleted successfully", fail: "Failed to delete orphan" },
    onSuccess: () => {
      refetch();
    },
  });
  const requestOrphanDeletion = async (entry: {
    id: string;
    entityName: string;
  }) => {
    const confirmed = await confirm({
      title: "Confirm orphan deletion",
      description: `Are you sure you want to permanently delete "${entry.entityName}"? This will remove the entity from the system.`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (confirmed) confirmDeleteMutation.mutate({ provenanceId: entry.id });
  };

  const dismissMutation = client.dismissOrphan.useMutation({
    toast: { ok: "Orphan dismissed. The entity is no longer tracked by GitOps", fail: "Failed to dismiss orphan" },
    onSuccess: () => {
      refetch();
    },
  });

  const synced = syncedPage?.items ?? [];
  const errors = errorPage?.items ?? [];
  const orphaned = orphanedPage?.items ?? [];
  const syncedTotal = syncedPage?.total ?? 0;
  const errorTotal = errorPage?.total ?? 0;
  const orphanedTotal = orphanedPage?.total ?? 0;
  // Deleting/dismissing the last entry of the last page leaves an empty page;
  // step back so the list does not vanish while entries remain.
  useEffect(() => {
    const errorFix = offsetAfterEmptyPage({
      offset: errorOffset,
      shown: errors.length,
      total: errorTotal,
      pageSize: SYNCED_PAGE_SIZE,
    });
    if (errorFix !== undefined) setErrorOffset(errorFix);
    const orphanedFix = offsetAfterEmptyPage({
      offset: orphanedOffset,
      shown: orphaned.length,
      total: orphanedTotal,
      pageSize: SYNCED_PAGE_SIZE,
    });
    if (orphanedFix !== undefined) setOrphanedOffset(orphanedFix);
  }, [
    errorOffset,
    errors.length,
    errorTotal,
    orphanedOffset,
    orphaned.length,
    orphanedTotal,
  ]);
  const withWarnings = synced.filter((e) => e.warnings.length > 0);

  const statusIcon = (status: Provenance["status"]) => {
    switch (status) {
      case "synced": {
        return <CheckCircle className="w-4 h-4 text-status-up-text" />;
      }
      case "error": {
        return <XCircle className="w-4 h-4 text-status-down-text" />;
      }
      case "orphaned": {
        return <AlertTriangle className="w-4 h-4 text-status-degraded-text" />;
      }
    }
  };

  const statusBadge = (status: Provenance["status"]) => (
    <StatusBadge
      status={provenanceStatusToKind({ status })}
      label={provenanceStatusLabel({ status })}
    />
  );

  const renderEntryList = (list: Provenance[], showOrphanActions: boolean) => (
    <div className="space-y-2">
      {list.map((entry) => {
        return (
        <Panel
          key={entry.id}
          surface="inset"
          className="flex items-center justify-between gap-3 hover:bg-hover transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            {statusIcon(entry.status)}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
                <span title={entry.entityName}>{entityDisplayName(entry)}</span>
                <Badge variant="outline" className="font-normal">
                  {kindLabel({ kind: entry.kind })}
                </Badge>
              </div>
              <div className="text-xs text-muted-foreground mt-0.5 truncate">
                {entry.repository}/{entry.filePath}
              </div>
              {entry.errorMessage && (
                <FormError className="mt-0.5 truncate text-xs">
                  {entry.errorMessage}
                </FormError>
              )}
              {entry.warnings.length > 0 && (
                <div className="mt-1 space-y-0.5">
                  {entry.warnings.map((warning, index) => (
                    <div
                      key={index}
                      className="text-xs text-status-degraded-text flex items-start gap-1"
                    >
                      <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                      <span className="truncate">{warning}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {statusBadge(entry.status)}
            {showOrphanActions && canManage && (
              <>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() =>
                    void requestOrphanDeletion({
                      id: entry.id,
                      entityName: `${kindLabel({ kind: entry.kind })} ${entityDisplayName(entry)}`,
                    })
                  }
                  title="Confirm deletion"
                >
                  <Trash className="w-4 h-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => dismissMutation.mutate({ provenanceId: entry.id })}
                  title="Dismiss orphan"
                >
                  <X className="w-4 h-4" />
                </Button>
              </>
            )}
          </div>
        </Panel>
        );
      })}
    </div>
  );

  if (
    syncedRead.state === "denied" ||
    errorRead.state === "denied" ||
    orphanedRead.state === "denied"
  ) {
    return null;
  }
  const failure =
    syncedRead.state === "error"
      ? syncedRead.error
      : errorRead.state === "error"
        ? errorRead.error
        : orphanedRead.state === "error"
          ? orphanedRead.error
          : undefined;
  if (failure) {
    return (
      <QueryErrorState
        error={failure}
        resource="the sync status"
        onRetry={refetch}
      />
    );
  }

  return (
    <>
      <div className="space-y-6">
        {/* Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <SummaryStat
            count={syncedTotal}
            label="Synced"
            status="up"
            animate={!isLowPower}
          />
          <SummaryStat
            count={errorPage?.total ?? 0}
            label="Errors"
            status="down"
            animate={!isLowPower}
          />
          <SummaryStat
            count={orphanedPage?.total ?? 0}
            label="Orphaned"
            status="degraded"
            animate={!isLowPower}
          />
          <SummaryStat
            count={withWarnings.length}
            label="Warnings"
            status="degraded"
            animate={!isLowPower}
          />
        </div>

        {/* Orphaned entities — shown first if any */}
        {orphaned.length > 0 && (
          <Card>
            <CardHeader>
              <CardHeaderRow>
                <CardTitle className="flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5 text-status-degraded-text" />
                  Orphaned entities
                </CardTitle>
              </CardHeaderRow>
              <p className="text-xs text-muted-foreground mt-1">
                These entities were removed from Git. Confirm deletion or dismiss to keep the entity.
              </p>
            </CardHeader>
            <CardContent>
              {renderEntryList(orphaned, true)}
              <ListPager
                offset={orphanedOffset}
                shown={orphaned.length}
                total={orphanedTotal}
                onOffsetChange={setOrphanedOffset}
              />
            </CardContent>
          </Card>
        )}

        {/* Warnings */}
        {withWarnings.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-status-degraded-text" />
                Sync warnings
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-1">
                These entities contain secret templates in non-secret fields. The templates will not be resolved.
              </p>
            </CardHeader>
            <CardContent>{renderEntryList(withWarnings, false)}</CardContent>
          </Card>
        )}

        {/* Errors */}
        {errors.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <XCircle className="w-5 h-5 text-status-down-text" />
                Sync errors
              </CardTitle>
            </CardHeader>
            <CardContent>
              {renderEntryList(errors, false)}
              <ListPager
                offset={errorOffset}
                shown={errors.length}
                total={errorTotal}
                onOffsetChange={setErrorOffset}
              />
            </CardContent>
          </Card>
        )}

        {/* Synced entities */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckCircle className="w-5 h-5 text-status-up-text" />
              Synced entities
            </CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="flex justify-center py-8"><Spinner label="Loading..." /></div>
            ) : synced.length === 0 ? (
              <EmptyState
                title="Nothing synced from Git yet"
                description="Once a sync run finds and applies YAML descriptors from your Git providers, the resulting Checkstack entities (systems, groups, health checks, …) appear here with provenance: which file they came from and which commit. That's how you know which resources are managed in Git versus created in the UI."
              />
            ) : (
              <>
                {renderEntryList(synced, false)}
                <ListPager
                  offset={syncedOffset}
                  shown={synced.length}
                  total={syncedTotal}
                  onOffsetChange={setSyncedOffset}
                />
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
};
