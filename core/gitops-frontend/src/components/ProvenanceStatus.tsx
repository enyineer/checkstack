import { usePluginClient, useApi, accessApiRef } from "@checkstack/frontend-api";
import type { StatusOrNeutral } from "@checkstack/common";
import {
  GitOpsApi,
  gitopsAccess,
  provenanceStatusToKind,
} from "@checkstack/gitops-common";
import type { Provenance } from "@checkstack/gitops-common";
import {
  Card,
  CardHeader,
  CardHeaderRow,
  CardTitle,
  CardContent,
  Button,
  EmptyState,
  ConfirmationModal,
  useToast,
  toastError,
  toastSuccess,
  usePerformance,
  cn,
  KpiValue,
  StatusBadge,
} from "@checkstack/ui";
import { useState } from "react";
import { CheckCircle, AlertTriangle, XCircle, Trash2, X } from "lucide-react";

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

export const ProvenanceStatus = () => {
  const client = usePluginClient(GitOpsApi);
  const accessApi = useApi(accessApiRef);
  const toast = useToast();

  const { isLowPower } = usePerformance();

  const { allowed: canManage } = accessApi.useAccess(gitopsAccess.provider.manage);

  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    provenanceId: string;
    entityName: string;
  }>({ isOpen: false, provenanceId: "", entityName: "" });

  const {
    data: provenanceEntries,
    isLoading,
    refetch,
  } = client.listProvenance.useQuery({});

  const confirmDeleteMutation = client.confirmOrphanDeletion.useMutation({
    onSuccess: () => {
      toastSuccess(toast, "Orphan deleted successfully");
      setConfirmModal({ isOpen: false, provenanceId: "", entityName: "" });
      void refetch();
    },
    onError: (error) => {
      toastError(toast, "Failed to delete orphan", error);
    },
  });

  const dismissMutation = client.dismissOrphan.useMutation({
    onSuccess: () => {
      toastSuccess(toast, "Orphan dismissed - entity is no longer tracked by GitOps");
      void refetch();
    },
    onError: (error) => {
      toastError(toast, "Failed to dismiss orphan", error);
    },
  });

  const entries = provenanceEntries ?? [];
  const synced = entries.filter((e) => e.status === "synced");
  const errors = entries.filter((e) => e.status === "error");
  const orphaned = entries.filter((e) => e.status === "orphaned");
  const withWarnings = entries.filter(
    (e) => e.warnings.length > 0 && e.status === "synced",
  );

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
    <StatusBadge status={provenanceStatusToKind({ status })} label={status} />
  );

  const renderEntryList = (list: Provenance[], showOrphanActions: boolean) => (
    <div className="space-y-2">
      {list.map((entry) => {
        return (
        <div
          key={entry.id}
          className="flex items-center justify-between gap-3 p-3 rounded-lg border border-border bg-surface-inset hover:bg-hover transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            {statusIcon(entry.status)}
            <div className="min-w-0">
              <div className="text-sm font-semibold text-foreground">
                <span className="font-normal text-muted-foreground">
                  {entry.kind}/
                </span>
                {entry.entityName}
              </div>
              <div className="text-xs text-muted-foreground mt-0.5 truncate">
                {entry.repository}/{entry.filePath}
              </div>
              {entry.errorMessage && (
                <div className="text-xs text-status-down-text mt-0.5 truncate">
                  {entry.errorMessage}
                </div>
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
                    setConfirmModal({
                      isOpen: true,
                      provenanceId: entry.id,
                      entityName: `${entry.kind}/${entry.entityName}`,
                    })
                  }
                  title="Confirm deletion"
                >
                  <Trash2 className="w-4 h-4" />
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
        </div>
        );
      })}
    </div>
  );

  return (
    <>
      <div className="space-y-6">
        {/* Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <SummaryStat
            count={synced.length}
            label="Synced"
            status="up"
            animate={!isLowPower}
          />
          <SummaryStat
            count={errors.length}
            label="Errors"
            status="down"
            animate={!isLowPower}
          />
          <SummaryStat
            count={orphaned.length}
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
                  Orphaned Entities
                </CardTitle>
              </CardHeaderRow>
              <p className="text-xs text-muted-foreground mt-1">
                These entities were removed from Git. Confirm deletion or dismiss to keep the entity.
              </p>
            </CardHeader>
            <CardContent>{renderEntryList(orphaned, true)}</CardContent>
          </Card>
        )}

        {/* Warnings */}
        {withWarnings.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-status-degraded-text" />
                Sync Warnings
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
                Sync Errors
              </CardTitle>
            </CardHeader>
            <CardContent>{renderEntryList(errors, false)}</CardContent>
          </Card>
        )}

        {/* Synced entities */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckCircle className="w-5 h-5 text-status-up-text" />
              Synced Entities
            </CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="text-center py-8 text-muted-foreground">Loading...</div>
            ) : synced.length === 0 ? (
              <EmptyState
                title="Nothing synced from Git yet"
                description="Once a sync run finds and applies YAML descriptors from your Git providers, the resulting Checkstack entities (systems, groups, health checks, …) appear here with provenance - what file they came from and which commit. That's how you know which resources are managed in Git versus created in the UI."
              />
            ) : (
              renderEntryList(synced, false)
            )}
          </CardContent>
        </Card>
      </div>

      <ConfirmationModal
        isOpen={confirmModal.isOpen}
        onClose={() => setConfirmModal({ isOpen: false, provenanceId: "", entityName: "" })}
        onConfirm={() => confirmDeleteMutation.mutate({ provenanceId: confirmModal.provenanceId })}
        title="Confirm Orphan Deletion"
        message={`Are you sure you want to permanently delete "${confirmModal.entityName}"? This will remove the entity from the system.`}
        confirmText="Delete"
        variant="danger"
      />
    </>
  );
};
