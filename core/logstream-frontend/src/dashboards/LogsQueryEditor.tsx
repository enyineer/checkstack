import { useEffect, useState } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  Input,
  Label,
  NumberInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";
import { LogstreamApi } from "@checkstack/logstream-common";
import type { TypedQueryEditorProps } from "@checkstack/dashboards-common";
import { SeverityBandPills } from "../components/SeverityBandPills";
import { toggleBand } from "../lib/explore-filters";
import {
  LOGS_MAX_LIMIT,
  LOGS_MODE_LABELS,
  LOGS_QUERY_MODES,
  LogsQuerySchema,
  type LogsQuery,
} from "./logs-data-source.logic";


/**
 * Query editor of the `logstream.logs` data source: a stream picker scoped to
 * the dashboard's system, the mode, and the mode's filters. Free-text fields
 * commit on blur / Enter so typing does not refetch on every keystroke.
 */
export function LogsQueryEditor({
  systemId,
  query,
  onChange,
}: TypedQueryEditorProps<LogsQuery>) {
  const client = usePluginClient(LogstreamApi);
  const streamsRead = client.listStreamsForSystem.useGatedQuery({ systemId });
  const isLoading = streamsRead.state === "loading";
  const streams = readyData(streamsRead)?.streams ?? [];
  // The stream picker's placeholder names WHY it is empty: a failed or denied
  // read is never shown as "no streams linked".
  const streamsPlaceholder =
    streamsRead.state === "loading"
      ? "Loading streams..."
      : streamsRead.state === "error"
        ? "Log streams could not be loaded."
        : streamsRead.state === "denied"
          ? "You cannot view log streams"
          : streams.length > 0
            ? "Select a stream"
            : streamsRead.state === "ready" && streamsRead.scope === "visible"
              ? "No log streams you can see are linked to this system"
              : "No log streams linked to this system";

  // Auto-select the only linked stream for a fresh query.
  const onlyStreamId = streams.length === 1 ? streams[0].id : null;
  useEffect(() => {
    if (!query.streamId && onlyStreamId) {
      onChange({ ...query, streamId: onlyStreamId });
    }
  }, [query, onlyStreamId, onChange]);

  const [text, setText] = useState(query.text);
  useEffect(() => setText(query.text), [query.text]);

  const commitText = () => {
    if (text !== query.text) onChange({ ...query, text });
  };

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label>Log stream</Label>
        <Select
          value={query.streamId || undefined}
          onValueChange={(streamId) => onChange({ ...query, streamId })}
          disabled={isLoading || streams.length === 0}
        >
          <SelectTrigger aria-label="Log stream">
            <SelectValue placeholder={streamsPlaceholder} />
          </SelectTrigger>
          <SelectContent>
            {streams.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label>Mode</Label>
        <Select
          value={query.mode}
          onValueChange={(v) => {
            const mode = LogsQuerySchema.shape.mode.safeParse(v);
            if (mode.success) onChange({ ...query, mode: mode.data });
          }}
        >
          <SelectTrigger aria-label="Mode">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {LOGS_QUERY_MODES.map((m) => (
              <SelectItem key={m} value={m}>
                {LOGS_MODE_LABELS[m]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5 sm:col-span-2">
        <Label>Severity</Label>
        <SeverityBandPills
          value={query.severityBands}
          onToggle={(band) =>
            onChange({
              ...query,
              severityBands: toggleBand(query.severityBands, band),
            })
          }
        />
        <p className="text-xs text-muted-foreground">
          {query.severityBands.length === 0
            ? "All severities."
            : query.mode === "patterns"
              ? "Only patterns whose worst severity is selected."
              : "Only the selected severities."}
        </p>
      </div>

      {query.mode === "events" && (
        <>
          <div className="space-y-1.5">
            <Label htmlFor="logs-query-text">Text contains</Label>
            <Input
              id="logs-query-text"
              value={text}
              placeholder="e.g. timeout"
              onChange={(e) => setText(e.target.value)}
              onBlur={commitText}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitText();
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="logs-query-limit">Max lines</Label>
            <NumberInput
              id="logs-query-limit"
              value={query.limit}
              onChange={(next) => {
                if (next !== undefined && next !== query.limit) onChange({ ...query, limit: next });
              }}
              min={1}
              max={LOGS_MAX_LIMIT}
              integer
              unit="lines"
            />
          </div>
        </>
      )}
    </div>
  );
}
