import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Search } from "lucide-react";
import {
  applySettingsKeywords,
  buildSettingsSearchIndex,
  searchSettings,
  type ResolvedSettingsPage,
  type SettingsSearchHit,
} from "@checkstack/common";
import { Input, cn, focusRing, useDebouncedValue } from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { CommandApi } from "@checkstack/command-common";
import { moveSelection, pageHits } from "../settings-route.logic";

const DEBOUNCE_MS = 150;

/** True when a keyboard event comes from a text field (don't steal `/` there). */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

/**
 * "Search settings": instant, client-side search over the settings the
 * caller may see (pages, sections and declared fields). `/` focuses it,
 * Up/Down/Enter pick a result, Esc clears. A field hit deep-links with
 * `#field-<id>`.
 */
export function SettingsSearch({
  pages,
}: {
  pages: readonly ResolvedSettingsPage[];
}): React.ReactElement {
  const navigate = useNavigate();
  // Two boxes may be mounted (sidebar + phone body): ids must not collide.
  const resultsId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(-1);
  // Focused with an empty query: the box lists every page, so it is the one
  // page picker (no separate dropdown on a narrow screen).
  const [browsing, setBrowsing] = useState(false);
  const debounced = useDebouncedValue(query, DEBOUNCE_MS);
  // Keywords only the backend knows (e.g. the secret stores registered on
  // this instance), for the pages the caller can open.
  const commandClient = usePluginClient(CommandApi);
  // Extra keywords only widen the search: a failed or denied read falls back
  // to the statically declared keywords (a neutral fallback, not an empty state).
  const runtime = readyData(
    commandClient.getSettingsKeywords.useGatedQuery(undefined, {
      staleTime: 5 * 60_000,
    }),
  );
  const index = useMemo(
    () =>
      buildSettingsSearchIndex({
        pages: applySettingsKeywords({ pages, contributions: runtime?.keywords ?? [] }),
      }),
    [pages, runtime],
  );
  const hits: SettingsSearchHit[] = useMemo(
    () =>
      debounced.trim() === ""
        ? browsing
          ? pageHits({ index })
          : []
        : searchSettings({ index, query: debounced, limit: 12 }),
    [index, debounced, browsing],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey) return;
      if (isTypingTarget(event.target)) return;
      event.preventDefault();
      inputRef.current?.focus();
    };
    globalThis.addEventListener("keydown", onKey);
    return () => globalThis.removeEventListener("keydown", onKey);
  }, []);

  const open = (hit: SettingsSearchHit) => {
    setQuery("");
    setSelected(-1);
    setBrowsing(false);
    navigate(hit.entry.path);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        setSelected((current) =>
          moveSelection({
            current,
            count: hits.length,
            delta: event.key === "ArrowDown" ? 1 : -1,
          }),
        );
        break;
      }
      case "Enter": {
        const hit = hits[selected] ?? hits[0];
        if (hit) {
          event.preventDefault();
          open(hit);
        }
        break;
      }
      case "Escape": {
        if (query !== "" || browsing) {
          event.preventDefault();
          setQuery("");
          setSelected(-1);
          setBrowsing(false);
        }
        break;
      }
      default: {
        break;
      }
    }
  };

  const showResults =
    (debounced.trim() !== "" && query.trim() !== "") ||
    (browsing && query.trim() === "");

  return (
    <div className="space-y-1">
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={showResults}
          aria-controls={resultsId}
          aria-label="Search settings"
          placeholder="Find a settings page"
          value={query}
          onFocus={() => setBrowsing(true)}
          onBlur={(event) => {
            // Keep the list while focus moves into it (a click on a result).
            const next = event.relatedTarget;
            if (next instanceof Node && listRef.current?.contains(next)) return;
            setBrowsing(false);
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelected(-1);
          }}
          onKeyDown={onKeyDown}
          className="h-8 pl-8"
        />
      </div>
      {showResults && (
        <ul
          ref={listRef}
          id={resultsId}
          role="listbox"
          aria-label="Settings search results"
          className="rounded-md border border-border bg-card py-1"
        >
          {hits.length === 0 ? (
            <li className="px-3 py-2 text-sm text-muted-foreground">
              No settings match.
            </li>
          ) : (
            hits.map((hit, position) => (
              <li
                key={`${hit.entry.path}:${hit.entry.label}`}
                role="option"
                aria-selected={position === selected}
              >
                <button
                  type="button"
                  onClick={() => open(hit)}
                  className={cn(
                    "block w-full px-3 py-1.5 text-left hover:bg-hover",
                    position === selected && "bg-inset",
                    focusRing,
                  )}
                >
                  <span className="block truncate text-sm text-foreground">
                    {hit.entry.label}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {hit.entry.breadcrumb}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
