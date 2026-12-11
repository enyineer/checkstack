import React from "react";
import {
  readyData,
  usePluginClient,
  useApi,
  accessApiRef,
  type SlotContext,
} from "@checkstack/frontend-api";
import { SystemTabsSlot, CatalogApi } from "@checkstack/catalog-common";
import {
  AnomalyApi,
  anomalyRoutes,
  type AnomalyDto,
} from "@checkstack/anomaly-common";
import { healthcheckRoutes } from "@checkstack/healthcheck-common";
import { resolveRoute, systemFilterHref } from "@checkstack/common";
import {
  DetailCard,
  CardHeader,
  CardTitle,
  CardContent,
  Button,
  QueryErrorState,
  cn,
} from "@checkstack/ui";
import {
  Activity,
  AlertTriangle,
  HelpCircle,
  TrendingUp,
  TrendingDown,
  ArrowRight,
  LineChart,
  Bell,
  BellOff,
  EyeOff,
  Layers,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { Link } from "react-router";
import {
  anomalyToneStyles,
  toneForState,
  widgetTone,
} from "./anomalyTone.logic";
import { parseFieldPath } from "./fieldPath.logic";

type Props = SlotContext<typeof SystemTabsSlot>;

// ─────────────────────────────────────────────────────────────────────────────
// Anomaly Row Component
// ─────────────────────────────────────────────────────────────────────────────

function AnomalyRow({
  anomaly,
  systemId,
  environmentLabel,
  isMuted,
  onToggleMute,
  isToggling,
  onSuppress,
  isSuppressing,
  canMute,
  canManage,
}: {
  anomaly: AnomalyDto;
  systemId: string;
  /**
   * Resolved environment label for an env-scoped anomaly (rendered as a pill
   * next to the field name). `undefined` for the env-less slice / cross-env
   * feed - no pill, matching the pre-per-env single-row look.
   */
  environmentLabel?: string;
  isMuted: boolean;
  onToggleMute: (fieldPath: string, isMuted: boolean) => void;
  isToggling: boolean;
  onSuppress: (anomalyId: string) => void;
  isSuppressing: boolean;
  /** Whether the user may mute notifications (any logged-in user). */
  canMute: boolean;
  /** Whether the user may suppress the anomaly (anomalyAccess.feed.operate). */
  canManage: boolean;
}) {
  const isSuspicious = anomaly.state === "suspicious";
  const isDrift = anomaly.kind === "drift";
  const parsed = parseFieldPath(anomaly.fieldPath);
  const deviationValue = anomaly.deviation?.toFixed(1) ?? "—";
  const isAbove = anomaly.direction === "above";

  const tone = anomalyToneStyles(toneForState(anomaly.state));

  const detailLink = resolveRoute(healthcheckRoutes.routes.historyDetail, {
    systemId,
    configId: anomaly.configurationId,
  });

  const StateIcon = isDrift
    ? LineChart
    : isSuspicious
      ? HelpCircle
      : AlertTriangle;

  const stateLabel = isDrift
    ? "drift"
    : isSuspicious
      ? "suspicious"
      : "confirmed";

  const DirectionIcon = isAbove ? TrendingUp : TrendingDown;

  return (
    <Link
      to={detailLink}
      className="group flex items-center gap-4 px-4 py-3 hover:bg-surface-inset transition-colors cursor-pointer"
    >
      {/* Status column — multi-encoded: hue + dot + icon + label. */}
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium",
          tone.pill,
        )}
      >
        <span className={cn("size-1.5 rounded-sm", tone.dot)} aria-hidden />
        <StateIcon className="h-3 w-3" />
        {stateLabel}
      </span>

      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium truncate">
            {parsed.label}
          </span>
          {parsed.source ? (
            <span className="text-xs text-muted-foreground shrink-0">
              {parsed.source}
            </span>
          ) : undefined}
          {environmentLabel ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-border/60 bg-surface-inset px-1.5 py-0.5 text-[10px] text-muted-foreground">
              <Layers className="h-2.5 w-2.5" />
              {environmentLabel}
            </span>
          ) : undefined}
          {isMuted && (
            <span className="text-[10px] text-muted-foreground bg-muted/60 px-1.5 py-0.5 rounded font-medium shrink-0 inline-flex items-center gap-0.5">
              <BellOff className="h-2.5 w-2.5" />
              muted
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 mt-0.5 text-xs text-muted-foreground">
          {isDrift ? (
            <span>
              Trending {isAbove ? "up" : "down"} from baseline {anomaly.baselineValue?.toFixed(1) ?? "—"}
            </span>
          ) : (
            <>
              <span className="font-mono tabular-nums">{anomaly.observedValue}</span>
              <span className="opacity-50">
                {isAbove ? "↑" : "↓"} baseline {anomaly.baselineValue?.toFixed(1)}
              </span>
            </>
          )}
          <span className="opacity-40">·</span>
          <span>
            {isSuspicious ? "Detected" : "Confirmed"}{" "}
            {formatDistanceToNow(
              new Date(isSuspicious ? anomaly.startedAt : (anomaly.confirmedAt ?? anomaly.startedAt)),
              { addSuffix: true },
            )}
          </span>
        </div>
      </div>

      {/* Deviation hero figure */}
      <div className="flex shrink-0 flex-col items-end leading-none">
        <span className="flex items-baseline gap-0.5">
          <span className={cn("text-2xl font-bold tabular-nums", tone.text)}>
            {deviationValue}
          </span>
          <span className={cn("text-sm font-semibold", tone.text)}>σ</span>
        </span>
        <span className="mt-1 inline-flex items-center gap-0.5 text-[11px] text-muted-foreground">
          <DirectionIcon className="h-3 w-3" />
          vs baseline
        </span>
      </div>

      {/* Row actions — calm at rest, revealed on hover. */}
      <div className="flex items-center gap-1 shrink-0">
        {canMute && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-muted-foreground hover:text-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
            disabled={isToggling}
            title={
              isMuted
                ? "Unmute notifications for this field"
                : "Mute notifications for this field"
            }
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onToggleMute(anomaly.fieldPath, isMuted);
            }}
          >
            {isMuted ? (
              <BellOff className="h-3.5 w-3.5" />
            ) : (
              <Bell className="h-3.5 w-3.5" />
            )}
          </Button>
        )}
        {canManage && !isSuspicious && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-muted-foreground hover:text-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
            disabled={isSuppressing}
            title="Suppress this anomaly until it changes again"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onSuppress(anomaly.id);
            }}
          >
            <EyeOff className="h-3.5 w-3.5" />
          </Button>
        )}
        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground/40 group-hover:text-muted-foreground transition-colors" />
      </div>
    </Link>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Widget
// ─────────────────────────────────────────────────────────────────────────────

export const SystemAnomalyWidget: React.FC<Props> = ({
  system,
}) => {
  const anomalyClient = usePluginClient(AnomalyApi);
  const catalogClient = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  // Muting notifications is a per-user preference (contract: userType "user"):
  // anyone who may see this system's anomalies may mute them for themselves,
  // so it is gated on the procedure's own verdict (anomaly read + system read),
  // never on the operate rule. Suppressing an anomaly is an OPERATE action for
  // everyone, derived from `suppressAnomaly` below. Anonymous visitors get
  // neither. The server enforces both regardless.
  const { isAuthenticated } = accessApi.useIsAuthenticated();
  const { allowed: muteAllowed } = accessApi.useProcedureAccess(
    AnomalyApi.contract.muteAnomalyNotification,
    { systemId: system.id },
  );
  const canMute = isAuthenticated && muteAllowed;
  // Suppress/unsuppress gate DERIVED from the procedure: a holder of the
  // operate rule (or a manager of THIS system via a team grant) with read
  // access to the system may suppress.
  const { allowed: canManage } = accessApi.useProcedureAccess(
    AnomalyApi.contract.suppressAnomaly,
    { systemId: system.id },
  );

  // Fetch only active anomalies — exclude recovered ones.
  // Two queries with React Query deduplication: confirmed anomalies + suspicious.
  const confirmedRead = anomalyClient.getAnomalies.useGatedQuery(
    { systemId: system.id, state: "anomaly", limit: 10 },
    { staleTime: 30_000 },
  );
  const suspiciousRead = anomalyClient.getAnomalies.useGatedQuery(
    { systemId: system.id, state: "suspicious", limit: 10 },
    { staleTime: 30_000 },
  );

  // The caller's own mutes (signed-in only): a missing read just shows every
  // field as unmuted, it never hides an anomaly.
  const mutes = readyData(
    anomalyClient.listAnomalyNotificationMutes.useGatedQuery(
      { systemId: system.id },
      { staleTime: 30_000 },
    ),
  );

  // Resolve env names for env-scoped anomaly rows (two envs of the same field
  // now surface as two rows). Same query the healthcheck overview/drawer issue,
  // so the cache entry is shared when those surfaces mount alongside this one.
  // Environment names are a label nicety: without them the row shows the id.
  const systemEnvironments = readyData(
    catalogClient.listSystemEnvironments.useGatedQuery(
      { systemId: system.id },
      { staleTime: 30_000 },
    ),
  );
  const envNameById = React.useMemo(
    () => new Map((systemEnvironments ?? []).map((e) => [e.id, e.name])),
    [systemEnvironments],
  );

  const mutedFields = React.useMemo(
    () => new Set((mutes ?? []).map((m) => m.fieldPath)),
    [mutes],
  );
  const isSystemMuted = mutedFields.has("");

  const muteMutation = anomalyClient.muteAnomalyNotification.useMutation({
    toast: { fail: "Failed to mute notifications" },
  });

  const unmuteMutation = anomalyClient.unmuteAnomalyNotification.useMutation({
    toast: { fail: "Failed to unmute notifications" },
  });

  const handleToggleMute = (fieldPath: string, currentlyMuted: boolean) => {
    if (currentlyMuted) {
      unmuteMutation.mutate({ systemId: system.id, fieldPath });
    } else {
      muteMutation.mutate({ systemId: system.id, fieldPath });
    }
  };

  // Suppressing removes the row from the active feed. The mutation invalidates
  // the anomaly plugin's own queries on success, so the active list (which
  // defaults to the "active" suppression filter) refetches without the row.
  const suppressMutation = anomalyClient.suppressAnomaly.useMutation({
    toast: { fail: "Failed to suppress anomaly" },
  });

  const handleSuppress = (anomalyId: string) => {
    suppressMutation.mutate({ systemId: system.id, anomalyId });
  };

  // A caller who may not read anomalies gets no widget at all.
  if (confirmedRead.state === "denied" || suspiciousRead.state === "denied") {
    return <></>;
  }

  // A failed read is never shown as "no anomalies" (the widget vanishing).
  const failedRead =
    confirmedRead.state === "error"
      ? confirmedRead
      : suspiciousRead.state === "error"
        ? suspiciousRead
        : undefined;
  if (failedRead?.state === "error") {
    return (
      <DetailCard className="relative overflow-hidden">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Activity className="h-4 w-4" />
            System anomalies
          </CardTitle>
        </CardHeader>
        <CardContent>
          <QueryErrorState
            error={failedRead.error}
            resource="anomalies"
            onRetry={() => void failedRead.refetch()}
          />
        </CardContent>
      </DetailCard>
    );
  }

  if (confirmedRead.state !== "ready" || suspiciousRead.state !== "ready") {
    return (
      <DetailCard className="relative overflow-hidden">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Activity className="h-4 w-4" />
            System anomalies
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex h-16 items-center justify-center text-sm text-muted-foreground">
            Loading anomalies...
          </div>
        </CardContent>
      </DetailCard>
    );
  }

  const confirmedAnomalies = confirmedRead.data;
  const suspiciousAnomalies = suspiciousRead.data;
  // Confirmed anomalies first, then suspicious
  const activeAnomalies = [...confirmedAnomalies, ...suspiciousAnomalies];

  if (activeAnomalies.length === 0) {
    return <></>;
  }

  const confirmedCount = confirmedAnomalies.length;
  const suspiciousCount = suspiciousAnomalies.length;
  const activeCount = activeAnomalies.length;

  const isToggling = muteMutation.isPending || unmuteMutation.isPending;

  const accent = anomalyToneStyles(widgetTone({ confirmedCount }));
  const confirmedStyles = anomalyToneStyles("warn");
  const suspiciousStyles = anomalyToneStyles("unknown");

  return (
    <DetailCard className="relative overflow-hidden transition-all">
      {/* Status accent stripe: worst active state encoded by hue + position. */}
      <span
        className={cn("absolute inset-y-0 left-0 w-1", accent.accent)}
        aria-hidden
      />
      <CardHeader className="pl-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="text-3xl font-bold tabular-nums leading-none text-foreground">
              {activeCount}
            </span>
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-1.5 text-base">
                <Activity className="h-4 w-4 text-status-warn" />
                System anomalies
              </CardTitle>
              <p className="mt-0.5 text-xs text-muted-foreground">
                active signals
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {confirmedCount > 0 && (
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium",
                  confirmedStyles.pill,
                )}
              >
                <span
                  className={cn("size-1.5 rounded-sm", confirmedStyles.dot)}
                  aria-hidden
                />
                <AlertTriangle className="h-3 w-3" />
                {confirmedCount}
              </span>
            )}
            {suspiciousCount > 0 && (
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium",
                  suspiciousStyles.pill,
                )}
              >
                <span
                  className={cn("size-1.5 rounded-sm", suspiciousStyles.dot)}
                  aria-hidden
                />
                <HelpCircle className="h-3 w-3" />
                {suspiciousCount}
              </span>
            )}
            <Link
              to={systemFilterHref({
                route: anomalyRoutes.routes.index,
                systemId: system.id,
              })}
              className="text-xs text-link hover:underline"
            >
              View all
            </Link>
            {canMute && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[11px] gap-1"
                disabled={isToggling}
                title={
                  isSystemMuted
                    ? "Resume anomaly notifications for this system"
                    : "Stop receiving any anomaly notifications for this system"
                }
                onClick={() => handleToggleMute("", isSystemMuted)}
              >
                {isSystemMuted ? (
                  <>
                    <BellOff className="h-3 w-3" />
                    Muted
                  </>
                ) : (
                  <>
                    <Bell className="h-3 w-3" />
                    Mute all
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <div className="flex flex-col divide-y divide-border/60">
          {activeAnomalies.map((anomaly) => (
            <AnomalyRow
              key={anomaly.id}
              anomaly={anomaly}
              systemId={system.id}
              environmentLabel={
                anomaly.environmentId
                  ? (envNameById.get(anomaly.environmentId) ??
                    anomaly.environmentId)
                  : undefined
              }
              isMuted={isSystemMuted || mutedFields.has(anomaly.fieldPath)}
              onToggleMute={handleToggleMute}
              isToggling={isToggling}
              onSuppress={handleSuppress}
              isSuppressing={suppressMutation.isPending}
              canMute={canMute}
              canManage={canManage}
            />
          ))}
        </div>
      </CardContent>
    </DetailCard>
  );
};
