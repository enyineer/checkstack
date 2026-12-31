import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Plus } from "lucide-react";
import { loadErrorText } from "@checkstack/common";
import { readyData, type GatedRead } from "@checkstack/frontend-api";
import {
  emptyStreamsText,
  STREAM_FACT_LABELS,
  STREAM_KIND_WORDS,
  type TelemetrySignal,
} from "@checkstack/telemetry-common";
import {
  Button,
  cn,
  DataTable,
  EmptyState,
  formatNumber,
  formatRelativeTime,
  NoValue,
  QueryBoundary,
  SettingsPageLayout,
  Skeleton,
  statusKindStyles,
  type ListColumns,
  type ListFactColumn,
} from "@checkstack/ui";
import { useStreamEnvironmentColumn } from "../components/useStreamEnvironmentColumn";

/** What the list needs to know of a stream of any kind. */
export interface ListedStream {
  id: string;
  name: string;
  description: string | null;
  environmentId: string | null;
}

/** What the list needs to know of a stream's recent activity. */
export interface ListedStreamSummary {
  id: string;
  lastReceivedAt: Date | string | null;
}

/** One number of a stream, such as "Errors (24h)". */
export interface StreamListFact<TSummary> {
  id: string;
  header: string;
  /** Sorts the column, and is what the cell shows. */
  value: (summary: TSummary) => number;
  /** The text of the cell when it is more than the number ("12 / 1,000"). */
  text?: (summary: TSummary) => string;
  /** Color of the number. An error is red, a warning is amber, the rest is muted. */
  tone?: (summary: TSummary) => "danger" | "warning" | "neutral";
  /** How long the column stays when the table gets narrow. */
  priority: "high" | "medium" | "low";
  /** Also on the card a phone shows. */
  card?: boolean;
  width: `${number}rem`;
}

export interface StreamListPageProps<TSummary extends ListedStreamSummary> {
  /** What the streams keep; every word on the page follows from it. */
  signal: TelemetrySignal;
  icon: React.ReactNode;
  /** The gated `listStreams` read. */
  streams: GatedRead<{ streams: readonly ListedStream[] }>;
  /** The gated `listStreamSummaries` read. */
  summaries: GatedRead<{ summaries: readonly TSummary[] }>;
  /** The environments to name, once they are loaded. */
  environments: readonly { id: string; name: string }[] | undefined;
  /** The caller may create a stream. */
  canCreate: boolean;
  detailHref: (args: { streamId: string }) => string;
  /** The numbers after "Last received". */
  facts: readonly StreamListFact<TSummary>[];
  /** The plugin's create dialog. */
  createDialog: (args: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
  }) => React.ReactNode;
}

const TONE_CLASS = {
  danger: cn("font-medium", statusKindStyles.down.text),
  warning: cn("font-medium", statusKindStyles.degraded.text),
  neutral: "text-muted-foreground",
} as const;

const getEnvironmentId = (stream: ListedStream) => stream.environmentId;

/**
 * The list of log, metric or trace streams under Settings > Telemetry. The
 * three stream plugins hand in their reads and their numbers; the columns, the
 * phone card, the empty page and the words are the same for all of them.
 */
export function StreamListPage<TSummary extends ListedStreamSummary>({
  signal,
  icon,
  streams: streamsRead,
  summaries,
  environments,
  canCreate,
  detailHref,
  facts,
  createDialog,
}: StreamListPageProps<TSummary>): React.ReactElement {
  const navigate = useNavigate();
  const [createOpen, setCreateOpen] = useState(false);
  const words = STREAM_KIND_WORDS[signal];
  const empty = emptyStreamsText({ signal });

  const ready = readyData(streamsRead);
  const streams = useMemo(() => [...(ready?.streams ?? [])], [ready]);
  const environmentColumn = useStreamEnvironmentColumn<ListedStream>({
    streams,
    getEnvironmentId,
    environments,
  });
  const summaryById = new Map(
    (readyData(summaries)?.summaries ?? []).map((summary) => [summary.id, summary]),
  );

  // Not known is never "0": a failed or refused read says nothing about the stream.
  const factCell = (
    streamId: string,
    render: (summary: TSummary) => React.ReactNode,
  ): React.ReactNode => {
    const summary = summaryById.get(streamId);
    if (summary) return render(summary);
    if (summaries.state === "loading") {
      return <Skeleton variant="text" className="h-4 w-10" />;
    }
    return (
      <span
        className="text-sm text-muted-foreground"
        title={summaries.state === "ready" ? undefined : loadErrorText({ thing: "the activity" })}
      >
        <NoValue ariaLabel="Not known" />
      </span>
    );
  };

  const createButton = canCreate ? (
    <Button onClick={() => setCreateOpen(true)}>
      <Plus className="h-4 w-4" />
      New {words.singular}
    </Button>
  ) : undefined;

  const columns: ListColumns<ListedStream> = {
    name: {
      text: (s) => s.name,
      description: (s) => s.description,
      to: (s) => detailHref({ streamId: s.id }),
    },
    facts: [
      // Its filter starts on every environment, not on the one in the top bar:
      // whoever manages streams must see all of them here.
      environmentColumn,
      {
        id: "lastReceived",
        header: STREAM_FACT_LABELS.lastReceived,
        priority: "medium",
        card: true,
        width: "8rem",
        sortValue: (s) => {
          const at = summaryById.get(s.id)?.lastReceivedAt;
          return at ? new Date(at).getTime() : 0;
        },
        cell: (s) =>
          factCell(s.id, (summary) => (
            <span className="text-sm text-muted-foreground tabular-nums">
              {summary.lastReceivedAt ? (
                formatRelativeTime(summary.lastReceivedAt)
              ) : (
                <NoValue word="Never" />
              )}
            </span>
          )),
      },
      ...facts.map(
        (fact): ListFactColumn<ListedStream> => ({
          id: fact.id,
          header: fact.header,
          priority: fact.priority,
          card: fact.card ?? false,
          width: fact.width,
          numeric: true,
          sortValue: (s) => {
            const summary = summaryById.get(s.id);
            return summary ? fact.value(summary) : 0;
          },
          cell: (s) =>
            factCell(s.id, (summary) => (
              <span
                className={cn(
                  "text-sm tabular-nums",
                  TONE_CLASS[fact.tone?.(summary) ?? "neutral"],
                )}
              >
                {fact.text?.(summary) ?? formatNumber(fact.value(summary))}
              </span>
            )),
        }),
      ),
    ],
  };

  return (
    <SettingsPageLayout width="table" title="Telemetry" createAction={createButton}>
      <QueryBoundary
        query={streamsRead}
        resource={words.plural}
        kind="table"
        empty={({ scope }) => (
          <EmptyState
            icon={icon}
            title={scope === "visible" ? `No ${words.plural} you can see` : empty.title}
            description={empty.description}
            steps={[...empty.steps]}
            ownsCreateAction
            actions={createButton}
          />
        )}
        isEmpty={() => streams.length === 0}
      >
        {() => (
          <DataTable
            noun={{ singular: words.singular, plural: words.plural }}
            data={streams}
            columns={columns}
            getRowId={(s) => s.id}
            onRowClick={(s) => void navigate(detailHref({ streamId: s.id }))}
            searchable
            defaultSort={{ columnId: "name", direction: "asc" }}
          />
        )}
      </QueryBoundary>
      {createDialog({ open: createOpen, onOpenChange: setCreateOpen })}
    </SettingsPageLayout>
  );
}
