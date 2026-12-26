import { Link } from "react-router";
import {
  resolveRoute,
  countLabel,
  formatDuration,
  } from "@checkstack/common";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { CatalogApi, catalogRoutes } from "@checkstack/catalog-common";
import {
  logSeverityToKind,
  LogstreamApi,
  logstreamRoutes,
  type LogPattern,
} from "@checkstack/logstream-common";
import { healthcheckRoutes } from "@checkstack/healthcheck-common";
import { TracestreamApi } from "@checkstack/tracestream-common";
import type { SignalsFiltersPatch } from "@checkstack/telemetry-common";
import {
  QueryErrorState,
  Button,
  Skeleton,
  StatusBadge,
  Subheading,
  formatNumber,
  standaloneLinkClass,
  cn,
} from "@checkstack/ui";
import {
  linkedSystemRows,
  linkedTraceWindow,
} from "../../lib/signals-tab.logic";
import { severityBandLabel } from "../../lib/severity-tone";
import { PatternTemplate } from "../PatternTemplate";

const MAX_SYSTEMS = 5;

function PanelSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-1.5 border-t border-border px-4 py-3">
      <Subheading variant="label">{title}</Subheading>
      {children}
    </section>
  );
}

const smallLinkClass = cn(standaloneLinkClass, "text-sm");

/**
 * How many log lines share the sample trace (a link label, never an empty
 * state: an unread count shows no link).
 */
function useTraceLineCount({
  traceId,
  window,
}: {
  traceId: string | undefined;
  window: { from: Date; to: Date } | undefined;
}): number {
  const logClient = usePluginClient(LogstreamApi);
  const traceLines = logClient.findEventsByTraceId.useGatedQuery(
    {
      traceId: traceId ?? "",
      from: window?.from ?? new Date(0),
      to: window?.to ?? new Date(0),
      limitPerStream: 50,
    },
    { enabled: traceId !== undefined && window !== undefined },
  );
  return (readyData(traceLines)?.matches ?? []).reduce(
    (sum, match) => sum + match.events.length,
    0,
  );
}

/**
 * System names for the linked-system links. Labels only: an unread list
 * falls back to the system ids.
 */
function useSystemNames({
  enabled,
}: {
  enabled: boolean;
}): ReadonlyArray<{ id: string; name: string }> | undefined {
  const catalogClient = usePluginClient(CatalogApi);
  const systems = catalogClient.listSystems.useGatedQuery({}, { enabled });
  return readyData(systems)?.systems;
}

/**
 * "Linked to the selected pattern": what a log pattern connects to. Every read
 * is one call for the ONE selected pattern (no per-row fetching):
 * `tracestream.findTraceById` and `logstream.findEventsByTraceId` follow a
 * sample traced line, `listSystemLinks` gives the systems of the pattern's
 * stream, and the system names come from the shared catalog list. Metrics are
 * reached through those systems.
 */
export function LinkedToPatternPanel({
  pattern,
  streamName,
  sampleLine,
  buildHref,
  onCreateAlert,
}: {
  pattern: LogPattern;
  streamName: string;
  /** A traced line of the pattern the tab already loaded, if any. */
  sampleLine: { traceId: string; ts: Date } | undefined;
  buildHref: (args: { kind: string; filters?: SignalsFiltersPatch }) => string;
  /** Opens the "alert when this pattern appears" dialog; absent when the caller may not create one. */
  onCreateAlert?: () => void;
}) {
  const logClient = usePluginClient(LogstreamApi);
  const traceClient = usePluginClient(TracestreamApi);

  const traceId = sampleLine?.traceId;
  const window = sampleLine
    ? linkedTraceWindow({ ts: sampleLine.ts })
    : undefined;

  const trace = traceClient.findTraceById.useGatedQuery(
    { traceId: traceId ?? "" },
    { enabled: traceId !== undefined },
  );
  const otherLines = useTraceLineCount({ traceId, window });
  const links = logClient.listSystemLinks.useGatedQuery({
    streamId: pattern.streamId,
  });
  const linkedIds = readyData(links)?.systemIds ?? [];
  const systems = useSystemNames({ enabled: linkedIds.length > 0 });
  const systemRows = linkedSystemRows({
    systemIds: linkedIds,
    systems,
    limit: MAX_SYSTEMS,
  });

  // Looked up on the server for the ONE selected pattern, as the caller: only
  // the checks they may open come back, so an empty list is not proof.
  const alertsQuery = logClient.listPatternAlerts.useGatedQuery({
    streamId: pattern.streamId,
    patternId: pattern.id,
  });

  const traceMatch = readyData(trace)?.matches[0];

  return (
    <aside
      aria-label="Linked to the selected pattern"
      data-nav-ok="detail panel, not navigation"
      className="self-start rounded-md border border-border bg-card"
    >
      <header className="space-y-2 px-4 py-3">
        <h2 className="text-sm font-bold text-foreground">
          Linked to the selected pattern
        </h2>
        <PatternTemplate template={pattern.template} />
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <StatusBadge
            status={logSeverityToKind({ band: pattern.band })}
            label={severityBandLabel(pattern.band)}
          />
          <span className="numeric">
            {countLabel({ count: pattern.totalCount, singular: "line" })}
          </span>
          <Link
            to={resolveRoute(logstreamRoutes.routes.detail, {
              streamId: pattern.streamId,
            })}
            className={smallLinkClass}
          >
            {streamName}
          </Link>
        </div>
      </header>

      <PanelSection title="Alerts">
        {alertsQuery.state === "loading" ? (
          <Skeleton variant="text" className="h-4 w-40" />
        ) : alertsQuery.state === "error" ? (
          <QueryErrorState compact error={alertsQuery.error} resource="the alerts" onRetry={() => void alertsQuery.refetch()} />
        ) : alertsQuery.state === "ready" ? alertsQuery.data.alerts
            .length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {alertsQuery.scope === "visible"
              ? "No alert you can see watches this pattern."
              : "No alert watches this pattern."}
          </p>
        ) : (
          <ul className="space-y-1">
            {alertsQuery.data.alerts.map((alert) => (
              <li key={alert.id}>
                <Link
                  to={resolveRoute(healthcheckRoutes.routes.edit, {
                    configId: alert.id,
                  })}
                  className={smallLinkClass}
                >
                  {alert.name}
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
        {onCreateAlert && (
          <Button variant="secondary" size="sm" onClick={onCreateAlert}>
            Alert when this pattern appears
          </Button>
        )}
      </PanelSection>

      <PanelSection title="Trace">
        {traceId === undefined ? (
          <p className="text-sm text-muted-foreground">
            No line of this pattern in view carries a trace id.
          </p>
        ) : trace.state === "loading" ? (
          <Skeleton variant="text" className="h-4 w-40" />
        ) : trace.state === "error" ? (
          <QueryErrorState compact error={trace.error} resource="the trace" onRetry={() => void trace.refetch()} />
        ) : traceMatch ? (
          <div className="space-y-1 text-sm">
            <Link
              to={buildHref({ kind: "traces", filters: { trace: traceId } })}
              className={smallLinkClass}
            >
              {traceMatch.summary.rootServiceName ?? "Trace"}
              {traceMatch.summary.rootSpanName
                ? ` ${traceMatch.summary.rootSpanName}`
                : ""}
            </Link>
            <p className="numeric text-xs text-muted-foreground">
              {formatDuration({
                ms: traceMatch.summary.durationMs,
                style: "compact",
                fractional: true,
              })} ·{" "}
              {countLabel({ count: traceMatch.summary.spanCount, singular: "span" })}
              {traceMatch.summary.hasError
                ? ` · ${traceMatch.summary.errorSpanCount} failing`
                : ""}{" "}
              · in {traceMatch.streamName}
            </p>
            {otherLines > 0 && (
              <Link
                to={buildHref({ kind: "logs", filters: { trace: traceId } })}
                className={smallLinkClass}
              >
                {formatNumber(otherLines)} log{" "}
                {otherLines === 1 ? "line" : "lines"} in this trace
              </Link>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            The trace is not in any trace stream you can read.
          </p>
        )}
      </PanelSection>

      <PanelSection title="Systems">
        {links.state === "loading" ? (
          <Skeleton variant="text" className="h-4 w-32" />
        ) : links.state === "error" ? (
          <QueryErrorState compact error={links.error} resource="the linked systems" onRetry={() => void links.refetch()} />
        ) : links.state === "ready" ? systemRows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            This stream is not linked to a system.
          </p>
        ) : (
          <ul className="space-y-1">
            {systemRows.map((system) => (
              <li key={system.id}>
                <Link
                  to={resolveRoute(catalogRoutes.routes.systemDetail, {
                    systemId: system.id,
                  })}
                  className={smallLinkClass}
                >
                  {system.name}
                </Link>
              </li>
            ))}
            {linkedIds.length > MAX_SYSTEMS && (
              <li className="text-xs text-muted-foreground">
                and {linkedIds.length - MAX_SYSTEMS} more
              </li>
            )}
          </ul>
        ) : null}
      </PanelSection>

      {systemRows.length > 0 && (
        <PanelSection title="Metrics">
          <Link
            to={buildHref({
              kind: "metrics",
              filters: { system: linkedIds },
            })}
            className={smallLinkClass}
          >
            Metrics of{" "}
            {systemRows.length === 1 ? systemRows[0]!.name : "these systems"}
          </Link>
        </PanelSection>
      )}
    </aside>
  );
}
