import { loadErrorText } from "@checkstack/common";
import { useEffect } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  NumberInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Toggle,
  FormGrid,
  FormRow,
  FormGridAction,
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
  const streamsRead = client.listStreamsForSystem.useGatedQuery({ systemId });
  const streamsLoading = streamsRead.state === "loading";
  const streams = readyData(streamsRead)?.streams ?? [];
  // The stream picker's placeholder names WHY it is empty: a failed or denied
  // read is never shown as "no streams linked".
  const streamsPlaceholder =
    streamsRead.state === "loading"
      ? "Loading streams..."
      : streamsRead.state === "error"
        ? loadErrorText({ thing: "the trace streams" })
        : streamsRead.state === "denied"
          ? "You cannot view trace streams"
          : streams.length > 0
            ? "Select a stream"
            : streamsRead.state === "ready" && streamsRead.scope === "visible"
              ? "No trace streams you can see are linked to this system"
              : "No trace streams linked to this system";

  // Picker options: an unloaded list falls back to no options.
  const servicesRead = client.listServices.useGatedQuery(
    { streamId: query.streamId },
    { enabled: query.streamId.length > 0 },
  );
  const services = readyData(servicesRead)?.services ?? [];

  const operationsRead = client.listOperations.useGatedQuery(
    { streamId: query.streamId, serviceName: query.serviceName },
    { enabled: query.streamId.length > 0 && query.serviceName.length > 0 },
  );
  const operations = readyData(operationsRead)?.operations ?? [];

  // Auto-select the only linked stream for a fresh query.
  const onlyStreamId = streams.length === 1 ? streams[0].id : null;
  useEffect(() => {
    if (!query.streamId && onlyStreamId) {
      onChange({ ...query, streamId: onlyStreamId });
    }
  }, [query, onlyStreamId, onChange]);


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
    <FormGrid>
      <FormRow label="Trace stream">
        <Select
          value={query.streamId || null}
          onValueChange={(streamId) =>
            onChange({ ...query, streamId, serviceName: "", spanName: "" })
          }
          disabled={streamsLoading || streams.length === 0}
        >
          <SelectTrigger aria-label="Trace stream">
            <SelectValue
              placeholder={streamsPlaceholder}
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
      </FormRow>
      <FormRow label="Mode">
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
      </FormRow>
      <FormRow label="Service">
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
      </FormRow>
      <FormRow label="Operation">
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
      </FormRow>

      {query.mode === "traces" && (
        <>
      <FormGridAction>
        <div className="flex items-center gap-2">
            <Toggle
              checked={query.onlyErrors}
              onCheckedChange={(onlyErrors) => onChange({ ...query, onlyErrors })}
              ariaLabel="Only traces with errors"
            />
            <span className="text-sm">Only traces with errors</span>
          </div>
      </FormGridAction>
      <FormRow label="Max traces" htmlFor="traces-query-limit">
        <NumberInput
              id="traces-query-limit"
              value={query.limit}
              onValueChange={(next) => {
                if (next !== null && next !== query.limit) onChange({ ...query, limit: next });
              }}
              min={1}
              max={TRACES_MAX_LIMIT}
              integer
              unit="traces"
            />
      </FormRow>
        </>
      )}

    </FormGrid>
  );
}
