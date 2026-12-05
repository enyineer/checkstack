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
  Toggle,
} from "@checkstack/ui";
import { TracestreamApi } from "@checkstack/tracestream-common";
import type { TypedQueryEditorProps } from "@checkstack/dashboards-common";
import {
  TRACES_MAX_LIMIT,
  TRACES_MODE_LABELS,
  TRACES_QUERY_MODES,
  TracesQuerySchema,
  type TracesQuery,
} from "./traces-data-source.logic";

/** Radix Select forbids an empty item value - stands in for "any". */
const ALL = "__all__";

function clampLimit(raw: string, fallback: number): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(TRACES_MAX_LIMIT, Math.max(1, n));
}

/**
 * Query editor of the `tracestream.traces` data source: a stream picker scoped
 * to the dashboard's system, an optional service / operation selection and the
 * mode. Changing the service clears the operation (operations are per service).
 */
export function TracesQueryEditor({
  systemId,
  query,
  onChange,
}: TypedQueryEditorProps<TracesQuery>) {
  const client = usePluginClient(TracestreamApi);
  const { data: streamData, isLoading: streamsLoading } =
    client.listStreamsForSystem.useQuery({ systemId });
  const streams = streamData?.streams ?? [];

  const { data: serviceData } = client.listServices.useQuery(
    { streamId: query.streamId },
    { enabled: query.streamId.length > 0 },
  );
  const services = serviceData?.services ?? [];

  const { data: operationData } = client.listOperations.useQuery(
    { streamId: query.streamId, serviceName: query.serviceName },
    { enabled: query.streamId.length > 0 && query.serviceName.length > 0 },
  );
  const operations = operationData?.operations ?? [];

  // Auto-select the only linked stream for a fresh query.
  const onlyStreamId = streams.length === 1 ? streams[0].id : null;
  useEffect(() => {
    if (!query.streamId && onlyStreamId) {
      onChange({ ...query, streamId: onlyStreamId });
    }
  }, [query, onlyStreamId, onChange]);

  const [limit, setLimit] = useState(String(query.limit));
  useEffect(() => setLimit(String(query.limit)), [query.limit]);
  const commitLimit = () => {
    const next = clampLimit(limit, query.limit);
    setLimit(String(next));
    if (next !== query.limit) onChange({ ...query, limit: next });
  };

  // Keep a stored selection visible even if it fell out of the lists.
  const serviceNames = services.map((s) => s.serviceName);
  if (query.serviceName && !serviceNames.includes(query.serviceName)) {
    serviceNames.unshift(query.serviceName);
  }
  const spanNames = [...new Set(operations.map((o) => o.spanName))];
  if (query.spanName && !spanNames.includes(query.spanName)) {
    spanNames.unshift(query.spanName);
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label>Trace stream</Label>
        <Select
          value={query.streamId || undefined}
          onValueChange={(streamId) =>
            onChange({ ...query, streamId, serviceName: "", spanName: "" })
          }
          disabled={streamsLoading || streams.length === 0}
        >
          <SelectTrigger aria-label="Trace stream">
            <SelectValue
              placeholder={
                streamsLoading
                  ? "Loading streams..."
                  : streams.length === 0
                    ? "No trace streams linked to this system"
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
            const mode = TracesQuerySchema.shape.mode.safeParse(v);
            if (mode.success) onChange({ ...query, mode: mode.data });
          }}
        >
          <SelectTrigger aria-label="Mode">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TRACES_QUERY_MODES.map((m) => (
              <SelectItem key={m} value={m}>
                {TRACES_MODE_LABELS[m]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label>Service</Label>
        <Select
          value={query.serviceName || ALL}
          onValueChange={(v) =>
            onChange({
              ...query,
              serviceName: v === ALL ? "" : v,
              spanName: "",
            })
          }
          disabled={!query.streamId}
        >
          <SelectTrigger aria-label="Service">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All services</SelectItem>
            {serviceNames.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label>Operation</Label>
        <Select
          value={query.spanName || ALL}
          onValueChange={(v) =>
            onChange({ ...query, spanName: v === ALL ? "" : v })
          }
          disabled={!query.streamId || !query.serviceName}
        >
          <SelectTrigger aria-label="Operation">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All operations</SelectItem>
            {spanNames.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {query.mode === "traces" && (
        <>
          <div className="flex items-center gap-2">
            <Toggle
              checked={query.onlyErrors}
              onCheckedChange={(onlyErrors) => onChange({ ...query, onlyErrors })}
              aria-label="Only traces with errors"
            />
            <span className="text-sm">Only traces with errors</span>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="traces-query-limit">Max traces</Label>
            <Input
              id="traces-query-limit"
              type="number"
              min={1}
              max={TRACES_MAX_LIMIT}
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
