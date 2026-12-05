import { useEffect, useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  Input,
  Label,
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

function clampLimit(raw: string, fallback: number): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(LOGS_MAX_LIMIT, Math.max(1, n));
}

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
  const { data, isLoading } = client.listStreamsForSystem.useQuery({
    systemId,
  });
  const streams = data?.streams ?? [];

  // Auto-select the only linked stream for a fresh query.
  const onlyStreamId = streams.length === 1 ? streams[0].id : null;
  useEffect(() => {
    if (!query.streamId && onlyStreamId) {
      onChange({ ...query, streamId: onlyStreamId });
    }
  }, [query, onlyStreamId, onChange]);

  const [text, setText] = useState(query.text);
  const [limit, setLimit] = useState(String(query.limit));
  useEffect(() => setText(query.text), [query.text]);
  useEffect(() => setLimit(String(query.limit)), [query.limit]);

  const commitText = () => {
    if (text !== query.text) onChange({ ...query, text });
  };
  const commitLimit = () => {
    const next = clampLimit(limit, query.limit);
    setLimit(String(next));
    if (next !== query.limit) onChange({ ...query, limit: next });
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
            <SelectValue
              placeholder={
                isLoading
                  ? "Loading streams..."
                  : streams.length === 0
                    ? "No log streams linked to this system"
                    : "Select a stream"
              }
            />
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
            <Input
              id="logs-query-limit"
              type="number"
              min={1}
              max={LOGS_MAX_LIMIT}
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              onBlur={commitLimit}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitLimit();
              }}
            />
          </div>
        </>
      )}
    </div>
  );
}
