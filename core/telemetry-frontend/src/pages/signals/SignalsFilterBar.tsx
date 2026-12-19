import React, { useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import {
  Button,
  IdText,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  cn,
  focusRing,
} from "@checkstack/ui";
import {
  SIGNALS_FILTER_LABELS,
  type SignalsFilterKey,
  type SignalsFilterOptions,
  type SignalsFilters,
  type SignalsFiltersPatch,
} from "@checkstack/telemetry-common";
import {
  addableFilterKeys,
  addFilterPatch,
  buildSignalsChips,
  removeChipPatch,
} from "./signals-page.logic";

/** Fixed choices for keys whose values are a small closed set. */
const FIXED_CHOICES: Partial<Record<SignalsFilterKey, string[]>> = {
  level: ["fatal", "error", "warn", "info", "debug", "trace"],
  status: ["ok", "error"],
};

function AddFilterForm({
  filters,
  filterKey,
  options,
  onAdd,
}: {
  filters: SignalsFilters;
  filterKey: SignalsFilterKey;
  options: SignalsFilterOptions;
  onAdd: (patch: SignalsFiltersPatch) => void;
}): React.ReactElement {
  const [text, setText] = useState("");
  const current = filters[filterKey];
  const taken = new Set(Array.isArray(current) ? current : []);
  const choices = (
    options[filterKey] ??
    FIXED_CHOICES[filterKey]?.map((value) => ({ value, label: value })) ??
    []
  ).filter((choice) => !taken.has(choice.value));

  return (
    <div className="space-y-2">
      {choices.length > 0 && (
        <ul className="max-h-56 overflow-y-auto" aria-label="Choices">
          {choices.map((choice) => (
            <li key={choice.value}>
              <button
                type="button"
                className={cn(
                  "w-full rounded-sm px-2 py-1 text-left text-sm hover:bg-hover",
                  focusRing,
                )}
                onClick={() =>
                  onAdd(addFilterPatch({ filters, filterKey, value: choice.value }))
                }
              >
                {choice.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim().length === 0) return;
          onAdd(addFilterPatch({ filters, filterKey, value: text }));
        }}
      >
        <Input
          autoFocus
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={`${SIGNALS_FILTER_LABELS[filterKey]} value`}
          aria-label={`${SIGNALS_FILTER_LABELS[filterKey]} value`}
        />
        <Button type="submit" size="sm" variant="secondary">
          Add
        </Button>
      </form>
    </div>
  );
}

/**
 * The explorer's filter chip row: one removable chip per active filter the
 * current tab honours, plus "Add filter" (a key, then a value from the tab's
 * reported options or typed).
 */
export function SignalsFilterBar({
  filters,
  supported,
  options,
  onChange,
  onPickerKeyChange,
}: {
  filters: SignalsFilters;
  supported: readonly SignalsFilterKey[];
  options: SignalsFilterOptions;
  onChange: (patch: SignalsFiltersPatch) => void;
  /** Reports the key whose value is being picked (lazy option loading). */
  onPickerKeyChange?: (key: SignalsFilterKey | undefined) => void;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [pendingKey, setPendingKeyState] = useState<
    SignalsFilterKey | undefined
  >();
  const setPendingKey = (key: SignalsFilterKey | undefined) => {
    setPendingKeyState(key);
    onPickerKeyChange?.(key);
  };
  const chips = useMemo(
    () => buildSignalsChips({ filters, supported, options }),
    [filters, supported, options],
  );
  const addable = addableFilterKeys({ filters, supported });

  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Filters">
      {chips.map((chip) => (
        <span
          key={chip.id}
          className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card pl-2 pr-1 text-sm text-foreground"
        >
          <span className="max-w-64 truncate">
            {chip.idDisplay ? (
              <>
                {chip.idDisplay.prefix}{" "}
                <IdText value={chip.idDisplay.shortId} className="text-sm" />
              </>
            ) : (
              chip.label
            )}
          </span>
          <button
            type="button"
            aria-label={`Remove ${chip.label}`}
            className={cn(
              "rounded-sm p-0.5 text-muted-foreground hover:bg-hover hover:text-foreground",
              focusRing,
            )}
            onClick={() => onChange(removeChipPatch({ filters, chip }))}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </span>
      ))}
      {addable.length > 0 && (
        <Popover
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next) setPendingKey(undefined);
          }}
        >
          <PopoverTrigger asChild>
            <Button variant="ghost" size="sm">
              <Plus className="mr-1 h-3.5 w-3.5" />
              Add filter
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 p-2">
            {pendingKey === undefined ? (
              <ul aria-label="Filter keys">
                {addable.map((filterKey) => (
                  <li key={filterKey}>
                    <button
                      type="button"
                      className={cn(
                        "w-full rounded-sm px-2 py-1 text-left text-sm hover:bg-hover",
                        focusRing,
                      )}
                      onClick={() => setPendingKey(filterKey)}
                    >
                      {SIGNALS_FILTER_LABELS[filterKey]}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <AddFilterForm
                filters={filters}
                filterKey={pendingKey}
                options={options}
                onAdd={(patch) => {
                  onChange(patch);
                  setOpen(false);
                  setPendingKey(undefined);
                }}
              />
            )}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
