import { loadErrorText } from "@checkstack/common";
import { useEffect, useState } from "react";
import {
  readyData,
  usePluginClient,
  type ReadState,
} from "@checkstack/frontend-api";
import {
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useDebouncedValue,
  FormGrid,
  FormRow,
} from "@checkstack/ui";
import { Plus, X } from "lucide-react";
import { MAX_GROUP_BY_VALUES, MetricstreamApi } from "@checkstack/metricstream-common";
import type { TypedQueryEditorProps } from "@checkstack/dashboards-common";
import {
  METRIC_AGGREGATIONS,
  METRIC_AGGREGATION_LABELS,
  maxEditableLabelFilters,
  type MetricQuery,
} from "@checkstack/metricstream-common";

/** Radix Select forbids an empty item value; this stands in for "none". */
const NONE = "__none__";
const PICKER_LIMIT = 200;

/**
 * The stream picker's placeholder for each read state: a failed or denied read
 * never reads as "No streams linked to this system", and a list filtered to
 * the caller's grants says "you can see".
 */
export function streamPlaceholder({
  read,
  count,
}: {
  read: ReadState<unknown>;
  count: number;
}): string {
  switch (read.state) {
    case "loading": {
      return "Loading streams...";
    }
    case "error": {
      return loadErrorText({ thing: "the streams" });
    }
    case "denied": {
      return "You cannot read this system's streams";
    }
    case "idle": {
      return "Select a stream";
    }
    case "ready": {
      if (count > 0) return "Select a stream";
      return read.scope === "visible"
        ? "No linked streams you can see"
        : "No streams linked to this system";
    }
  }
}

/**
 * Compact query editor of the `metricstream.metric` data source: stream (scoped
 * to the dashboard's system), metric, aggregation, label filters and group-by.
 */
export function MetricQueryEditor({
  systemId,
  query,
  onChange,
}: TypedQueryEditorProps<MetricQuery>) {
  const client = usePluginClient(MetricstreamApi);
  const patch = (next: Partial<MetricQuery>) => onChange({ ...query, ...next });

  const streamsRead = client.listStreamsForSystem.useGatedQuery({ systemId });
  // Picker options; the placeholder below names every non-ready state.
  const streams = readyData(streamsRead)?.streams ?? [];

  // Auto-select the first stream for a fresh query - most systems link exactly
  // one stream. A stored selection is never overwritten.
  const firstStreamId = streams[0]?.id;
  useEffect(() => {
    if (!firstStreamId || query.streamId) return;
    onChange({ ...query, streamId: firstStreamId });
  }, [firstStreamId, query, onChange]);

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 250);
  // Picker options (a failed read just offers no names to pick).
  const namesData = readyData(
    client.listMetricNames.useGatedQuery(
      {
        streamId: query.streamId,
        query: debouncedSearch.trim() || undefined,
        limit: PICKER_LIMIT,
      },
      { enabled: !!query.streamId },
    ),
  );
  const names = namesData?.names ?? [];
  const selectedInfo = names.find((n) => n.name === query.metricName);

  const keysData = readyData(
    client.listLabelKeys.useGatedQuery(
      { streamId: query.streamId, metricName: query.metricName },
      { enabled: !!query.streamId && !!query.metricName },
    ),
  );
  const labelKeys = keysData?.keys ?? [];

  const maxFilters = maxEditableLabelFilters({ groupBy: query.groupBy });
  const setFilter = (
    index: number,
    next: Partial<{ key: string; value: string }>,
  ) =>
    patch({
      labelFilters: query.labelFilters.map((f, i) =>
        i === index ? { ...f, ...next } : f,
      ),
    });

  return (
    <div className="space-y-3">
      <FormGrid>
        <FormRow label="Stream">
          <Select
            value={query.streamId || null}
            onValueChange={(streamId) =>
              patch({ streamId, metricName: "", labelFilters: [], groupBy: "" })
            }
          >
            <SelectTrigger>
              <SelectValue
                placeholder={streamPlaceholder({
                  read: streamsRead,
                  count: streams.length,
                })}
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
        <FormRow label="Aggregation">
          <Select
            value={query.aggregation}
            onValueChange={(value) => {
              const aggregation = METRIC_AGGREGATIONS.find((a) => a === value);
              if (aggregation) patch({ aggregation });
            }}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {METRIC_AGGREGATIONS.map((a) => (
                <SelectItem key={a} value={a}>
                  {METRIC_AGGREGATION_LABELS[a]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormRow>
      </FormGrid>

      <div className="space-y-1.5">
        <Label>Metric</Label>
        <div className="flex flex-wrap gap-2">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search metrics..."
            className="w-40"
            disabled={!query.streamId}
          />
          <Select
            value={query.metricName || null}
            onValueChange={(metricName) =>
              patch({ metricName, labelFilters: [], groupBy: "" })
            }
            disabled={!query.streamId}
          >
            <SelectTrigger className="min-w-0 flex-1">
              <SelectValue placeholder="Select a metric" />
            </SelectTrigger>
            <SelectContent>
              {/* Keep the current selection visible while a search hides it. */}
              {query.metricName && !selectedInfo && (
                <SelectItem value={query.metricName}>{query.metricName}</SelectItem>
              )}
              {names.map((m) => (
                <SelectItem key={m.name} value={m.name}>
                  <span className="font-mono">{m.name}</span>
                  <span className="ml-2 text-xs text-muted-foreground">
                    {m.type}
                    {m.unit ? ` · ${m.unit}` : ""}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {query.aggregation === "rate" && selectedInfo?.type === "gauge" && (
          <p className="text-xs text-muted-foreground">
            Rate applies to counters; this metric is a gauge, so pick another
            aggregation.
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label>Label filters</Label>
        {query.labelFilters.map((filter, index) => (
          <LabelFilterRow
            key={index}
            streamId={query.streamId}
            metricName={query.metricName}
            labelKeys={labelKeys}
            filter={filter}
            onKeyChange={(key) => setFilter(index, { key, value: "" })}
            onValueChange={(value) => setFilter(index, { value })}
            onRemove={() =>
              patch({
                labelFilters: query.labelFilters.filter((_, i) => i !== index),
              })
            }
          />
        ))}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={
            !query.metricName || query.labelFilters.length >= maxFilters
          }
          onClick={() =>
            patch({
              labelFilters: [...query.labelFilters, { key: "", value: "" }],
            })
          }
        >
          <Plus className="mr-1 h-3.5 w-3.5" />
          Add filter
        </Button>
      </div>

      <div className="space-y-1.5">
        <Label>Group by</Label>
        <Select
          value={query.groupBy || NONE}
          onValueChange={(value) =>
            patch({
              groupBy: value === NONE ? "" : value,
              // Grouping reserves one filter slot.
              labelFilters:
                value === NONE
                  ? query.labelFilters
                  : query.labelFilters.slice(
                      0,
                      maxEditableLabelFilters({ groupBy: value }),
                    ),
            })
          }
          disabled={!query.metricName}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>None (one series)</SelectItem>
            {query.groupBy && !labelKeys.includes(query.groupBy) && (
              <SelectItem value={query.groupBy}>{query.groupBy}</SelectItem>
            )}
            {labelKeys.map((key) => (
              <SelectItem key={key} value={key}>
                {key}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {query.groupBy && (
          <p className="text-xs text-muted-foreground">
            One series per value. With more than {MAX_GROUP_BY_VALUES} values, the largest{" "}
            {MAX_GROUP_BY_VALUES - 1} are drawn and the rest is added up as Other.
          </p>
        )}
      </div>
    </div>
  );
}

function LabelFilterRow({
  streamId,
  metricName,
  labelKeys,
  filter,
  onKeyChange,
  onValueChange,
  onRemove,
}: {
  streamId: string;
  metricName: string;
  labelKeys: string[];
  filter: { key: string; value: string };
  onKeyChange: (key: string) => void;
  onValueChange: (value: string) => void;
  onRemove: () => void;
}) {
  const client = usePluginClient(MetricstreamApi);
  const valuesData = readyData(
    client.listLabelValues.useGatedQuery(
      { streamId, metricName, key: filter.key, limit: PICKER_LIMIT },
      { enabled: !!streamId && !!metricName && !!filter.key },
    ),
  );
  const values = valuesData?.values ?? [];

  return (
    <div className="flex items-center gap-2">
      <Select value={filter.key || null} onValueChange={onKeyChange}>
        <SelectTrigger className="min-w-0 flex-1">
          <SelectValue placeholder="Label" />
        </SelectTrigger>
        <SelectContent>
          {filter.key && !labelKeys.includes(filter.key) && (
            <SelectItem value={filter.key}>{filter.key}</SelectItem>
          )}
          {labelKeys.map((key) => (
            <SelectItem key={key} value={key}>
              {key}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span className="text-sm text-muted-foreground">=</span>
      <Select
        value={filter.value || null}
        onValueChange={onValueChange}
        disabled={!filter.key}
      >
        <SelectTrigger className="min-w-0 flex-1">
          <SelectValue placeholder="Value" />
        </SelectTrigger>
        <SelectContent>
          {filter.value && !values.includes(filter.value) && (
            <SelectItem value={filter.value}>{filter.value}</SelectItem>
          )}
          {values.map((value) => (
            <SelectItem key={value} value={value}>
              {value}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-9 w-9 shrink-0"
        aria-label="Remove filter"
        onClick={onRemove}
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}
