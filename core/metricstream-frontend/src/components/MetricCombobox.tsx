import { useId, useRef, useState } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { MetricstreamApi } from "@checkstack/metricstream-common";
import {
  QueryErrorState,
  Input,
  Popover,
  PopoverAnchor,
  PopoverContent,
  Spinner,
  cn,
  useDebouncedValue,
} from "@checkstack/ui";
import { Check } from "lucide-react";
import { comboboxInputValue, serverQuery } from "../lib/metric-combobox.logic";

const PICKER_LIMIT = 200;

export interface MetricChoice {
  name: string;
  unit: string | undefined;
}

export interface MetricComboboxProps {
  streamId: string;
  /** The chosen metric name, shown in the field while it is closed; `null` while none is chosen. */
  value: string | null;
  onChange: (choice: MetricChoice) => void;
  className?: string;
}

/**
 * One search-and-select control for a stream's metrics: typing narrows the
 * list on the server, picking sets the metric. It replaces a separate search
 * box plus select that edited the same choice.
 */
export function MetricCombobox({
  streamId,
  value,
  onChange,
  className,
}: MetricComboboxProps) {
  const client = usePluginClient(MetricstreamApi);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const debounced = useDebouncedValue(query, 250);

  const namesRead = client.listMetricNames.useGatedQuery(
    { streamId, query: serverQuery({ typed: debounced }), limit: PICKER_LIMIT },
    { enabled: open },
  );
  // Picker options (neutral fallback); a failed read is shown in the list.
  const names = readyData(namesRead)?.names ?? [];

  const pick = (index: number) => {
    const metric = names[index];
    if (!metric) return;
    onChange({ name: metric.name, unit: metric.unit ?? undefined });
    setOpen(false);
    setQuery("");
  };

  return (
    <Popover open={open} onOpenChange={(next) => !next && setOpen(false)}>
      <PopoverAnchor asChild>
        <Input
          role="combobox"
          aria-label="Metric"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          placeholder="Type a metric name"
          className={className}
          value={comboboxInputValue({ open, query, chosen: value ?? undefined })}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setOpen(true);
              setActive((index) => Math.min(index + 1, Math.max(names.length - 1, 0)));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((index) => Math.max(index - 1, 0));
            } else if (event.key === "Enter" && open && names[active]) {
              event.preventDefault();
              pick(active);
            } else if (event.key === "Escape" && open) {
              event.preventDefault();
              setOpen(false);
            }
          }}
        />
      </PopoverAnchor>
      {open && (
        <PopoverContent
          align="start"
          sideOffset={4}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          className="max-h-64 w-[var(--radix-popover-trigger-width)] min-w-64 overflow-y-auto border-border-strong bg-card p-1"
        >
          <ul id={listId} ref={listRef} role="listbox" aria-label="Metrics">
            {names.map((metric, index) => (
              // clickable-ok: listbox option driven by the combobox input; the input owns the keyboard
              <li
                key={metric.name}
                role="option"
                aria-selected={metric.name === value}
                tabIndex={-1}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(index)}
                onMouseMove={() => setActive(index)}
                className={cn(
                  "flex cursor-pointer items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-sm",
                  index === active && "bg-hover",
                )}
              >
                <span className="truncate">{metric.name}</span>
                {metric.name === value && (
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />
                )}
              </li>
            ))}
          </ul>
          {namesRead.state === "error" && (
            <QueryErrorState compact className="px-2 py-1.5" error={namesRead.error} resource="the metrics" onRetry={() => void namesRead.refetch()} />
          )}
          {namesRead.state === "loading" && (
            <div className="px-2 py-1.5">
              <Spinner label="Loading..." />
            </div>
          )}
          {namesRead.state === "ready" && names.length === 0 && (
            <p className="px-2 py-1.5 text-sm text-muted-foreground">
              {query.trim() === ""
                ? "This stream has no metrics yet."
                : `No metric matches "${query.trim()}".`}
            </p>
          )}
        </PopoverContent>
      )}
    </Popover>
  );
}
