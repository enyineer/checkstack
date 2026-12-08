import { useMemo, useState } from "react";
import { useApi, usePluginClient, accessApiRef } from "@checkstack/frontend-api";
import {
  DataTable,
  StatusBadge,
  Badge,
  Button,
  Skeleton,
  QueryErrorState,
  EmptyState,
  ConfirmationModal,
  formatNumber,
  formatRelativeTime,
  formatDateTime,
  Tooltip,
  useToast,
  cn,
  type DataTableColumn,
} from "@checkstack/ui";
import { extractErrorMessage } from "@checkstack/common";
import {
  logSeverityToKind,
  LogstreamApi,
  type LogPattern,
} from "@checkstack/logstream-common";
import {
  ScrollText,
  Search,
  Trash2,
  Plus,
  Eye,
  EyeOff,
  Bell,
  BellOff,
  BellPlus,
} from "lucide-react";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { CreatePatternAlertDialog } from "../signals/CreatePatternAlertDialog";
import { severityBandLabel } from "../../lib/severity-tone";
import { PatternTemplate } from "../PatternTemplate";
import { PatternBuilderDialog } from "../PatternBuilderDialog";
import { MutePatternDialog } from "../MutePatternDialog";
import { describeMuteOutcome, describePatternMute } from "../../lib/pattern-mute";

export interface PatternsTabProps {
  streamId: string;
  streamName: string;
  onExplorePattern: (patternId: string) => void;
}

/**
 * Sort user-authored patterns before mined ones, then by cumulative count. This
 * is the STABLE base order; the DataTable's own (stable) sort preserves the
 * user-first tiebreak within equal keys of whichever column is active.
 */
function sortPatterns(patterns: LogPattern[]): LogPattern[] {
  return patterns.toSorted((a, b) => {
    if (a.origin !== b.origin) return a.origin === "user" ? -1 : 1;
    return b.totalCount - a.totalCount;
  });
}

/** Patterns tab: the stream's templates with counts, recency, origin and worst severity. */
export function PatternsTab({
  streamId,
  streamName,
  onExplorePattern,
}: PatternsTabProps) {
  const client = usePluginClient(LogstreamApi);
  const accessApi = useApi(accessApiRef);
  const toast = useToast();

  // The management view fetches hidden patterns too (so they can be unhidden
  // at any time); a toolbar toggle controls whether they are displayed.
  const { data, isLoading, isError, error, refetch } =
    client.listPatterns.useQuery({ streamId, limit: 500, includeHidden: true });

  const { allowed: canCreate } = accessApi.useProcedureAccess(
    LogstreamApi.contract.createPattern,
    { streamId },
  );

  // One coarse verdict for the tab (not per row); the dialog narrows to the
  // systems the caller may attach a check to.
  const { allowed: canCreateAlert } = accessApi.useSurfaceAccess(
    HealthCheckApi.contract.createConfiguration,
  );
  const [alertTarget, setAlertTarget] = useState<LogPattern | null>(null);

  const deleteMutation = client.deletePattern.useGatedMutation({
    gateInput: { streamId },
    onSuccess: () => {
      toast.success("Pattern deleted");
      setDeleteTarget(null);
    },
    // A pattern still referenced by a check returns a friendly 409 - surface the
    // server's message verbatim so the operator knows which checks to detach.
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const hiddenMutation = client.setPatternHidden.useGatedMutation({
    gateInput: { streamId },
    onSuccess: (pattern) => {
      toast.success(
        pattern.hidden
          ? "Pattern hidden - its lines keep counting, but raw lines are no longer stored"
          : "Pattern visible again - raw lines are stored from now on",
      );
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const mutedMutation = client.setPatternMuted.useGatedMutation({
    gateInput: { streamId },
    onSuccess: (result) => {
      setMuteTarget(null);
      if (!result.mute) {
        toast.success(
          "Pattern unmuted - its lines count toward alerting again from now on",
        );
        return;
      }
      const outcome = describeMuteOutcome({
        referencingChecks: result.referencingChecks,
      });
      if (outcome.warning) toast.warning(outcome.message);
      else toast.success(outcome.message);
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const [muteTarget, setMuteTarget] = useState<LogPattern | null>(null);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LogPattern | null>(null);
  const [showHidden, setShowHidden] = useState(false);

  const hiddenCount = useMemo(
    () => (data ?? []).filter((p) => p.hidden).length,
    [data],
  );
  const patterns = useMemo(
    () =>
      sortPatterns((data ?? []).filter((p) => showHidden || !p.hidden)),
    [data, showHidden],
  );

  const columns: DataTableColumn<LogPattern>[] = [
    {
      id: "template",
      header: "Template",
      searchValue: (p) => p.template,
      cell: (p) => <PatternTemplate template={p.template} />,
    },
    {
      id: "origin",
      header: "Origin",
      sortValue: (p) => (p.origin === "user" ? 0 : 1),
      cell: (p) => (
        <span className="flex items-center gap-1">
          {p.origin === "user" ? (
            <Badge variant="info">User</Badge>
          ) : (
            <Badge variant="outline">Mined</Badge>
          )}
          {p.hidden && <Badge variant="secondary">Hidden</Badge>}
          {p.mute && (
            <Tooltip
              content={describePatternMute({
                mute: p.mute,
                formatDate: formatDateTime,
              })}
            >
              <Badge variant="warning" className="gap-1">
                <BellOff className="h-3 w-3" />
                Muted
              </Badge>
            </Tooltip>
          )}
        </span>
      ),
    },
    {
      id: "severity",
      header: "Severity",
      sortValue: (p) => p.severityMax,
      cell: (p) => (
        <StatusBadge
          status={logSeverityToKind({ band: p.band })}
          label={severityBandLabel(p.band)}
        />
      ),
    },
    {
      id: "count",
      header: "Count",
      sortValue: (p) => p.totalCount,
      cell: (p) => (
        <span className="tabular-nums text-sm">{formatNumber(p.totalCount)}</span>
      ),
    },
    {
      id: "lastSeen",
      header: "Last seen",
      desktopOnly: true,
      sortValue: (p) => new Date(p.lastSeenAt).getTime(),
      cell: (p) => (
        <span className="text-sm text-muted-foreground tabular-nums">
          {formatRelativeTime(p.lastSeenAt)}
        </span>
      ),
    },
    {
      id: "actions",
      header: "",
      cell: (p) => (
        <div className="flex items-center justify-end gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              onExplorePattern(p.id);
            }}
          >
            <Search className="h-4 w-4" />
            Explore
          </Button>
          {canCreateAlert && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Alert when this pattern appears"
              title="Alert when this pattern appears"
              onClick={(e) => {
                e.stopPropagation();
                setAlertTarget(p);
              }}
            >
              <BellPlus className="h-4 w-4" />
            </Button>
          )}
          {mutedMutation.allowed && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={p.mute ? "Unmute pattern" : "Mute pattern"}
              title={
                p.mute
                  ? "Unmute: count its lines toward alerting again"
                  : "Mute: keep storing and counting, but stop alerting on its lines"
              }
              disabled={mutedMutation.isPending}
              onClick={(e) => {
                e.stopPropagation();
                if (p.mute) {
                  mutedMutation.mutate({
                    streamId,
                    patternId: p.id,
                    muted: false,
                  });
                } else {
                  setMuteTarget(p);
                }
              }}
            >
              {p.mute ? (
                <Bell className="h-4 w-4" />
              ) : (
                <BellOff className="h-4 w-4 text-muted-foreground" />
              )}
            </Button>
          )}
          {hiddenMutation.allowed && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={p.hidden ? "Unhide pattern" : "Hide pattern"}
              title={
                p.hidden
                  ? "Unhide: store raw lines again and show it in listings"
                  : "Hide: keep counting, but stop storing raw lines and drop it from listings"
              }
              onClick={(e) => {
                e.stopPropagation();
                hiddenMutation.mutate({
                  streamId,
                  patternId: p.id,
                  hidden: !p.hidden,
                });
              }}
            >
              {p.hidden ? (
                <Eye className="h-4 w-4" />
              ) : (
                <EyeOff className="h-4 w-4 text-muted-foreground" />
              )}
            </Button>
          )}
          {p.origin === "user" && deleteMutation.allowed && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Delete pattern"
              onClick={(e) => {
                e.stopPropagation();
                setDeleteTarget(p);
              }}
            >
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  const newPatternButton = canCreate ? (
    <Button size="sm" onClick={() => setBuilderOpen(true)}>
      <Plus className="h-4 w-4" />
      New pattern
    </Button>
  ) : undefined;

  // Reveal hidden patterns on demand so they can be unhidden later; the toggle
  // only appears once something is actually hidden (or currently revealed).
  const showHiddenToggle =
    hiddenCount > 0 || showHidden ? (
      <Button
        variant="outline"
        size="sm"
        aria-pressed={showHidden}
        onClick={() => setShowHidden((v) => !v)}
      >
        {showHidden ? (
          <EyeOff className="h-4 w-4" />
        ) : (
          <Eye className="h-4 w-4" />
        )}
        {showHidden ? "Conceal hidden" : `Show hidden (${hiddenCount})`}
      </Button>
    ) : undefined;

  const toolbar =
    newPatternButton || showHiddenToggle ? (
      <div className="flex items-center gap-2">
        {showHiddenToggle}
        {newPatternButton}
      </div>
    ) : undefined;

  const onCreated = (patternId: string) => {
    setHighlightId(patternId);
    // Fade the highlight after a few seconds; no animation, just a timed clear.
    setTimeout(() => setHighlightId((id) => (id === patternId ? null : id)), 4000);
  };

  if (isLoading) {
    return (
      <div className="space-y-2" aria-busy="true">
        <Skeleton variant="row" />
        <Skeleton variant="row" />
        <Skeleton variant="row" />
      </div>
    );
  }
  if (isError) {
    return (
      <QueryErrorState
        error={error}
        resource="patterns"
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <>
      {patterns.length === 0 ? (
        <EmptyState
          icon={<ScrollText className="h-8 w-8" />}
          title="No patterns yet"
          description="Checkstack groups similar lines into patterns as logs arrive. You can also create your own pattern up front."
          actions={newPatternButton}
        />
      ) : (
        <DataTable
          data={patterns}
          columns={columns}
          getRowId={(p) => p.id}
          searchable
          searchPlaceholder="Search templates..."
          defaultSort={{ columnId: "count", direction: "desc" }}
          onRowClick={(p) => onExplorePattern(p.id)}
          toolbar={toolbar}
          getRowProps={(p) => ({
            className: cn(
              p.hidden && "opacity-60",
              highlightId === p.id &&
                "bg-hover ring-1 ring-inset ring-border-strong",
            ),
          })}
        />
      )}

      <PatternBuilderDialog
        streamId={streamId}
        open={builderOpen}
        onOpenChange={setBuilderOpen}
        onCreated={onCreated}
        maskLine={(body) =>
          client.maskLine.call({ streamId, body }).then((r) => r.template)
        }
      />

      <CreatePatternAlertDialog
        pattern={alertTarget}
        streamName={streamName}
        onClose={() => setAlertTarget(null)}
      />

      <MutePatternDialog
        pattern={muteTarget}
        onClose={() => setMuteTarget(null)}
        isPending={mutedMutation.isPending}
        onConfirm={({ reason, until }) => {
          if (muteTarget) {
            mutedMutation.mutate({
              streamId,
              patternId: muteTarget.id,
              muted: true,
              reason,
              until,
            });
          }
        }}
      />

      <ConfirmationModal
        isOpen={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteMutation.mutate({ streamId, patternId: deleteTarget.id });
          }
        }}
        title="Delete pattern"
        message={
          <>
            This permanently deletes the user pattern{" "}
            <code className="font-mono text-xs">{deleteTarget?.template}</code>.
            Lines already classified into it keep their label; new lines will be
            re-mined. A pattern still referenced by a health check cannot be
            deleted.
          </>
        }
        confirmText="Delete pattern"
        variant="danger"
        isLoading={deleteMutation.isPending}
      />
    </>
  );
}
