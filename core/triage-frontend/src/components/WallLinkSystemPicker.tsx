import React, { useEffect, useMemo, useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { TriageApi } from "@checkstack/triage-common";
import {
  Button,
  Checkbox,
  Input,
  useDebouncedValue,
} from "@checkstack/ui";
import {
  SYSTEM_PICKER_PAGE_SIZE,
  pageOffset,
  pickerRangeLabel,
  rememberNames,
  toggleSelection,
} from "../logic/systemPicker.logic";

const SEARCH_DEBOUNCE_MS = 250;

/**
 * Searchable, paged picker of the systems the caller may freeze into a wall
 * link. Reads `triage.searchWallLinkSystems`, so a creator with thousands of
 * readable systems can find any of them by name (the wall read behind the old
 * picker stopped at 200). The selection keeps names across searches and is
 * shown above the list.
 */
export function WallLinkSystemPicker({
  selectedIds,
  onChange,
  onNamesChange,
  labelledBy,
}: {
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  /** Called with every system name seen so far (for the summary and chips). */
  onNamesChange?: (names: ReadonlyMap<string, string>) => void;
  labelledBy?: string;
}): React.ReactElement {
  const client = usePluginClient(TriageApi);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const query = useDebouncedValue(search.trim(), SEARCH_DEBOUNCE_MS);
  const offset = pageOffset({ page });

  const result = client.searchWallLinkSystems.useGatedQuery(
    { query: query === "" ? undefined : query, limit: SYSTEM_PICKER_PAGE_SIZE, offset },
    { placeholderData: (previous) => previous },
  );
  const systems = useMemo(() => result.data?.systems ?? [], [result.data]);
  const total = result.data?.total ?? 0;

  // Remember names so a picked system keeps its name once a search hides it.
  useEffect(() => {
    setNames((known) => {
      const next = rememberNames({ known, systems });
      return next.size === known.size ? known : next;
    });
  }, [systems]);
  useEffect(() => {
    onNamesChange?.(names);
  }, [names, onNamesChange]);

  const selected = new Set(selectedIds);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Input
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(0);
          }}
          placeholder="Search systems..."
          className="h-8"
          aria-label="Search systems"
        />
        <span className="shrink-0 text-xs text-muted-foreground">
          {selectedIds.length}{" "}
          {selectedIds.length === 1 ? "system" : "systems"} selected
        </span>
      </div>
      {selectedIds.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Selected systems">
          {selectedIds.map((id) => (
            <li key={id}>
              <button
                type="button"
                className="rounded border border-border bg-surface-inset px-2 py-0.5 text-xs text-foreground hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={`Remove ${names.get(id) ?? id}`}
                onClick={() =>
                  onChange(toggleSelection({ selectedIds, id, on: false }))
                }
              >
                {names.get(id) ?? "Unknown system"} ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <div
        role="group"
        aria-labelledby={labelledBy}
        className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-border bg-surface-inset p-2"
      >
        {result.isLoading ? (
          <p className="text-xs text-muted-foreground">Loading systems...</p>
        ) : systems.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {query === "" ? "No systems available" : "No matches"}
          </p>
        ) : (
          systems.map((system) => (
            <label
              key={system.id}
              className="flex cursor-pointer items-center gap-2 text-sm"
            >
              <Checkbox
                checked={selected.has(system.id)}
                onCheckedChange={(checked) =>
                  onChange(
                    toggleSelection({
                      selectedIds,
                      id: system.id,
                      on: Boolean(checked),
                    }),
                  )
                }
              />
              {system.name}
            </label>
          ))
        )}
      </div>
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{pickerRangeLabel({ offset, shown: systems.length, total })}</span>
        <span className="flex gap-1.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={page === 0}
            onClick={() => setPage((current) => Math.max(0, current - 1))}
          >
            Previous
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!result.data?.hasMore}
            onClick={() => setPage((current) => current + 1)}
          >
            Next
          </Button>
        </span>
      </div>
    </div>
  );
}
