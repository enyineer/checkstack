import { useMemo, useState } from "react";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  DataTable,
  Badge,
  Button,
  Skeleton,
  QueryErrorState,
  EmptyState,
  useConfirm,
  formatNumber,
  timeColumn,
  formatDateTime,
  Tooltip,
  useToast,
  cn,
  type ListColumns,
  StatusBadge,
} from "@checkstack/ui";
import { userFacingErrorText, doneText } from "@checkstack/common";
import {
  logSeverityToKind,
  LogstreamApi,
  type LogPattern,
} from "@checkstack/logstream-common";
import {
  ScrollText,
  Search,
  Plus,
  Database,
  DatabaseZap,
  Eye,
  EyeOff,
  Bell,
  BellOff,
  BellPlus,
} from "lucide-react";
import { CreatePatternAlertDialog } from "../signals/CreatePatternAlertDialog";
import { useCanCreatePatternAlert } from "../../hooks/usePatternAlertAccess";
import { severityBandLabel } from "../../lib/severity-tone";
import { patternText } from "../../lib/pattern-text";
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

/** Patterns tab: the stream's patterns with counts, last time, origin and worst severity. */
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
  const patternsRead = client.listPatterns.useGatedQuery({
    streamId,
    limit: 500,
    includeHidden: true,
  });
  const data = readyData(patternsRead);

  const { allowed: canCreate } = accessApi.useProcedureAccess(
    LogstreamApi.contract.createPattern,
    { streamId },
  );

  // One verdict for the tab (not per row): may the caller create a health check
  // AND manage at least one system to attach it to? Otherwise no bell.
  const canCreateAlert = useCanCreatePatternAlert();
  const [alertTarget, setAlertTarget] = useState<LogPattern | null>(null);

  const deleteMutation = client.deletePattern.useGatedMutation({
    gateInput: { streamId },
    toast: { ok: doneText({ thing: "Pattern", done: "deleted" }) },
    // A pattern still referenced by a check returns a friendly 409 - surface the
    // server's message verbatim so the operator knows which checks to detach.
    onError: (err) => toast.error(userFacingErrorText({ error: err })),
  });

  const hiddenMutation = client.setPatternHidden.useGatedMutation({
    gateInput: { streamId },
    toast: {
      ok: (pattern) =>
        pattern.hidden
          ? "New lines like this are counted, but not stored."
          : "New lines like this are stored again.",
    },
  });

  const mutedMutation = client.setPatternMuted.useGatedMutation({
    gateInput: { streamId },
    onSuccess: (result) => {
      setMuteTarget(null);
      if (!result.mute) {
        toast.success(
          "Pattern unmuted. New lines count again.",
        );
        return;
      }
      const outcome = describeMuteOutcome({
        referencingChecks: result.referencingChecks,
      });
      if (outcome.warning) toast.warning(outcome.message);
      else toast.success(outcome.message);
    },
    onError: (err) => toast.error(userFacingErrorText({ error: err })),
  });

  const [muteTarget, setMuteTarget] = useState<LogPattern | null>(null);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const confirm = useConfirm();
  const requestDelete = async (pattern: LogPattern) => {
    const confirmed = await confirm.confirmDelete({
      type: "pattern",
      name: "this pattern",
      loses:
        "Lines that already belong to it keep their label. New lines are sorted into patterns again. A pattern that a health check still uses cannot be deleted.",
      details: <PatternTemplate template={pattern.template} />,
    });
    if (confirmed) {
      deleteMutation.mutate({ streamId, patternId: pattern.id });
    }
  };
  // New lines are gone for good, so it asks first (DEF-11).
  const requestStopStoring = (pattern: LogPattern) =>
    confirm.confirmAction({
      action: "stopStoring",
      name: "lines like this",
      effect:
        "New lines are counted but not kept. Lines you already have stay.",
      details: <PatternTemplate template={pattern.template} />,
      run: () =>
        hiddenMutation.mutateAsync({
          streamId,
          patternId: pattern.id,
          hidden: true,
        }),
    });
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

  const columns: ListColumns<LogPattern> = {
    name: {
      id: "template",
      text: (p) => patternText({ template: p.template }),
    },
    facts: [
      {
        id: "severity",
        header: "Severity",
        priority: "high",
        card: true,
        sortValue: (p) => p.severityMax,
        cell: (p) => <StatusBadge status={logSeverityToKind({ band: p.band })} size="sm" label={severityBandLabel(p.band)} />,
      },
      {
        id: "origin",
        header: "Origin",
        priority: "medium",
        card: true,
        width: "10rem",
        sortValue: (p) => (p.origin === "user" ? 0 : 1),
        cell: (p) => (
          <span className="flex flex-wrap items-center gap-1">
            {p.origin === "user" ? (
              <Badge variant="secondary">Added by hand</Badge>
            ) : (
              <Badge variant="outline">Found automatically</Badge>
            )}
            {p.hidden && <Badge variant="secondary">Not stored</Badge>}
            {p.mute && (
              <Tooltip
                content={describePatternMute({
                  mute: p.mute,
                  formatDate: formatDateTime,
                })}
              >
                <Badge variant="outline" className="gap-1">
                  <BellOff className="h-3 w-3" />
                  Muted
                </Badge>
              </Tooltip>
            )}
          </span>
        ),
      },
      {
        id: "count",
        header: "Lines",
        priority: "high",
        card: true,
        width: "6rem",
        numeric: true,
        sortValue: (p) => p.totalCount,
        cell: (p) => (
          <span className="tabular-nums text-sm">{formatNumber(p.totalCount)}</span>
        ),
      },
      timeColumn<LogPattern>({
        id: "lastSeen",
        header: "Last seen",
        priority: "low",
        value: (p) => p.lastSeenAt,
      }),
    ],
    actions: (p) => ({
      primary: {
        label: "Explore",
        icon: Search,
        onClick: () => onExplorePattern(p.id),
      },
      more: [
        ...(canCreateAlert
          ? [
              {
                label: "Alert when it appears",
                icon: BellPlus,
                onClick: () => setAlertTarget(p),
              },
            ]
          : []),
        ...(mutedMutation.allowed
          ? [
              {
                label: p.mute ? "Unmute" : "Mute",
                icon: p.mute ? Bell : BellOff,
                disabledReason: mutedMutation.isPending ? "Saving..." : undefined,
                onClick: () => {
                  if (p.mute) {
                    mutedMutation.mutate({
                      streamId,
                      patternId: p.id,
                      muted: false,
                    });
                  } else {
                    setMuteTarget(p);
                  }
                },
              },
            ]
          : []),
        ...(hiddenMutation.allowed
          ? [
              {
                label: p.hidden ? "Store again" : "Stop storing",
                icon: p.hidden ? Database : DatabaseZap,
                onClick: () => {
                  if (!p.hidden) {
                    void requestStopStoring(p);
                    return;
                  }
                  hiddenMutation.mutate(
                    { streamId, patternId: p.id, hidden: false },
                    {
                      onError: (err) =>
                        toast.error(userFacingErrorText({ error: err })),
                    },
                  );
                },
              },
            ]
          : []),
        ...(p.origin === "user" && deleteMutation.allowed
          ? [{ kind: "delete" as const, onClick: () => void requestDelete(p) }]
          : []),
      ],
    }),
  };

  const newPatternButton = canCreate ? (
    <Button size="sm" onClick={() => setBuilderOpen(true)}>
      <Plus className="h-4 w-4" />
      New pattern
    </Button>
  ) : undefined;

  // Show the patterns that are not stored on demand, so they can be stored
  // again; the toggle only appears once there is one.
  const showHiddenToggle =
    hiddenCount > 0 || showHidden ? (
      <Button
        variant="secondary"
        size="sm"
        aria-pressed={showHidden}
        onClick={() => setShowHidden((v) => !v)}
      >
        {showHidden ? (
          <EyeOff className="h-4 w-4" />
        ) : (
          <Eye className="h-4 w-4" />
        )}
        {showHidden
          ? "Hide the ones not stored"
          : `Show ${formatNumber(hiddenCount)} not stored`}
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

  if (patternsRead.state === "denied") return null;
  if (patternsRead.state === "loading" || patternsRead.state === "idle") {
    return (
      <div className="space-y-2" aria-busy="true">
        <Skeleton variant="row" />
        <Skeleton variant="row" />
        <Skeleton variant="row" />
      </div>
    );
  }
  if (patternsRead.state === "error") {
    return (
      <QueryErrorState
        error={patternsRead.error}
        resource="patterns"
        onRetry={() => void patternsRead.refetch()}
      />
    );
  }

  return (
    <>
      {patterns.length === 0 ? (
        <EmptyState
          icon={<ScrollText className="h-8 w-8" />}
          title="No patterns yet"
          description="Checkstack groups similar lines into patterns as logs arrive. You can also add your own."
          actions={newPatternButton}
        />
      ) : (
        <DataTable
          noun={{ singular: "pattern", plural: "patterns" }}
          data={patterns}
          columns={columns}
          getRowId={(p) => p.id}
          searchable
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
    </>
  );
}
