import React from "react";
import { Check } from "lucide-react";

import { cn, focusRing, touchTargetHeight } from "../utils";
import { Chip } from "./Chip";
import { Input } from "./Input";
import { QueryErrorState } from "./QueryErrorState";
import { Popover, PopoverAnchor, PopoverContent } from "./Popover";
import {
  appendPage,
  toggleId,
  removeId,
  resolveLocalResources,
  searchLocalResources,
  selectedIds,
  selectedLabel,
  type PickableResource,
  type ResourcePage,
  type SelectedResource,
} from "./ResourcePicker.logic";


/** Letters whose NAME starts with a vowel sound ("an SLO", "an HTTP check"). */
const VOWEL_SOUND_LETTERS = "AEFHILMNORSX";

/** Words that start with a vowel letter but a consonant sound ("a user"). */
const CONSONANT_SOUND_PREFIX = /^(uni|use|usu|uti|uter|ubiq|ura|eu|one|once)/i;

/** Words that start with a consonant letter but a vowel sound ("an hour"). */
const SILENT_H_PREFIX = /^(hour|honest|honou?r|heir)/i;

/**
 * "a system", "an environment", "a user", "an hour", "an SLO": the article
 * that fits the first word's SOUND. Pure (UX critic L2: "a environment").
 */
export function withIndefiniteArticle({ noun }: { noun: string }): string {
  const word = noun.trim().split(/\s+/)[0] ?? "";
  const first = word.charAt(0);
  const isAcronym = word.length > 1 && word === word.toUpperCase() && /^[A-Z]/.test(word);
  const vowelSound = isAcronym
    ? VOWEL_SOUND_LETTERS.includes(first)
    : SILENT_H_PREFIX.test(word) ||
      (/^[aeiou]/i.test(word) && !CONSONANT_SOUND_PREFIX.test(word));
  return vowelSound ? `an ${noun}` : `a ${noun}`;
}

export {
  LOCAL_RESOURCE_PAGE_SIZE,
  resolveLocalResources,
  searchLocalResources,
} from "./ResourcePicker.logic";
export type {
  PickableResource,
  ResourcePage,
  SelectedResource,
} from "./ResourcePicker.logic";

interface ResourcePickerBaseProps {
  id?: string;
  /**
   * Search the resources the person may pick, a page at a time. The server
   * decides what is offered (caller-scoped), so the picker never filters.
   */
  search: (args: { query: string; offset: number }) => Promise<ResourcePage>;
  /**
   * Resolve the current selection for display. A selected resource the person
   * can no longer pick stays visible, labeled "No longer accessible".
   */
  resolveSelected: (ids: string[]) => Promise<SelectedResource[]>;
  /** Singular noun for the empty state and placeholder, e.g. "system". */
  noun?: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  /** Accessible name of the search field, when no `<label>` names it. */
  ariaLabel?: string;
  ariaDescribedBy?: string;
  onBlur?: () => void;
}

export type ResourcePickerProps = ResourcePickerBaseProps &
  (
    | {
        /** `single` (default): one resource id, `null` before a choice and after it was removed. */
        mode?: "single";
        value: string | null;
        onValueChange: (value: string | null) => void;
      }
    | {
        /** `multiple`: any number of resource ids, `[]` for none. */
        mode: "multiple";
        value: readonly string[];
        onValueChange: (value: string[]) => void;
      }
  );

const SEARCH_DEBOUNCE_MS = 250;

/**
 * The `search` / `resolveSelected` pair of a `ResourcePicker` over a short
 * list the caller already holds (see {@link searchLocalResources}). Stable
 * while `items` keeps its identity, so memoize the list.
 */
export function useLocalResourceSource({
  items,
}: {
  items: readonly PickableResource[];
}): Pick<ResourcePickerProps, "search" | "resolveSelected"> {
  return React.useMemo(
    () => ({
      search: async ({ query, offset }: { query: string; offset: number }) =>
        searchLocalResources({ items, query, offset }),
      resolveSelected: async (ids: string[]) => resolveLocalResources({ items, ids }),
    }),
    [items],
  );
}

/**
 * Searchable single or multiple select over server-side resources (systems,
 * health checks, streams, ...). Searching and paging happen on the server, so
 * it scales to any number of resources and only offers what the person may
 * use; an existing selection the person lost access to stays visible.
 *
 * The list renders in a portal anchored to the search field, so a dialog's
 * scroll area or an `overflow: hidden` card never clips it. Plain list, no
 * animation or blur of its own (the popover's entry animation is already
 * gated on `usePerformance`).
 */
export const ResourcePicker: React.FC<ResourcePickerProps> = (props) => {
  const {
    id,
    value,
    search,
    resolveSelected,
    noun = "resource",
    placeholder,
    disabled,
    invalid,
    onBlur,
    ariaLabel,
    ariaDescribedBy,
  } = props;
  const multiple = props.mode === "multiple";
  const listId = React.useId();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [items, setItems] = React.useState<PickableResource[]>([]);
  // The text `items` were found for; they lag behind what is typed.
  const [itemsQuery, setItemsQuery] = React.useState<string>();
  const [hasMore, setHasMore] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<{ error: unknown; retry: () => void } | undefined>();
  const [active, setActive] = React.useState(0);
  const [selected, setSelected] = React.useState<SelectedResource[]>([]);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const requestRef = React.useRef(0);

  const ids = selectedIds(value);
  const idsKey = ids.join(" ");

  // Resolve names of the current selection (kept even when inaccessible).
  React.useEffect(() => {
    let cancelled = false;
    if (ids.length === 0) {
      setSelected([]);
      return;
    }
    resolveSelected(ids)
      .then((resolved) => {
        if (!cancelled) setSelected(resolved);
      })
      .catch(() => {
        if (!cancelled) {
          setSelected(ids.map((selectedId) => ({ id: selectedId, name: null, accessible: true })));
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the id list, not the array identity
  }, [idsKey, resolveSelected]);

  const load = React.useCallback(
    async ({ nextQuery, offset }: { nextQuery: string; offset: number }) => {
      const request = ++requestRef.current;
      setLoading(true);
      setError(undefined);
      try {
        const page = await search({ query: nextQuery, offset });
        if (request !== requestRef.current) return;
        setItems((loaded) =>
          offset === 0 ? page.items : appendPage({ loaded, page: page.items }),
        );
        setHasMore(page.hasMore);
        setItemsQuery(nextQuery);
        if (offset === 0) setActive(0);
      } catch (loadError) {
        if (request !== requestRef.current) return;
        setError({ error: loadError, retry: () => void load({ nextQuery, offset }) });
      } finally {
        if (request === requestRef.current) setLoading(false);
      }
    },
    [search],
  );

  React.useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      void load({ nextQuery: query, offset: 0 });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [open, query, load]);

  // Close when focus leaves the whole picker.
  const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    // The list is portaled out of the container: focus moving into it
    // (e.g. "Show more") is still inside the picker.
    if (containerRef.current?.contains(next) || listRef.current?.contains(next)) return;
    setOpen(false);
    onBlur?.();
  };

  const remove = (removedId: string) => {
    if (props.mode === "multiple") props.onValueChange(removeId({ value: props.value, id: removedId }));
    else props.onValueChange(null);
  };

  const pick = (resource: PickableResource) => {
    if (props.mode === "multiple") props.onValueChange(toggleId({ value: props.value, id: resource.id }));
    else props.onValueChange(resource.id);
    if (!multiple) {
      setOpen(false);
      setQuery("");
    }
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((index) => Math.min(index + 1, Math.max(items.length - 1, 0)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter" && open) {
      // Not while the list still answers an older text: Enter would pick a
      // record the person has not seen for what they typed.
      const current = itemsQuery === query;
      if (items[active] || !current) event.preventDefault();
      if (current && items[active]) pick(items[active]);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
    }
  };

  const selectedSet = new Set(ids);
  const activeId = open && items[active] ? `${listId}-option-${active}` : undefined;

  return (
    <div ref={containerRef} className="relative min-w-0 space-y-1.5" onBlur={handleBlur}>
      {selected.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={`Selected ${noun}s`}>
          {selected.map((resource) => (
            <li key={resource.id} className="max-w-full">
              <Chip
                removeLabel={`Remove ${selectedLabel(resource)}`}
                {...(disabled
                  ? {}
                  : { onRemove: () => remove(resource.id) })}
                className={cn(!resource.accessible && "text-muted-foreground")}
              >
                {resource.accessible
                  ? selectedLabel(resource)
                  : `${selectedLabel(resource)} (No longer accessible)`}
              </Chip>
            </li>
          ))}
        </ul>
      )}
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (!next) setOpen(false);
        }}
      >
      <PopoverAnchor asChild>
      <Input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        autoComplete="off"
        value={query}
        disabled={disabled}
        invalid={invalid}
        placeholder={
          placeholder ??
          (multiple || ids.length === 0 ? `Search for ${withIndefiniteArticle({ noun })}` : `Search to replace the ${noun}`)
        }
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      </PopoverAnchor>
      {open && (
        <PopoverContent
          ref={listRef}
          align="start"
          sideOffset={4}
          // Focus stays in the search field (aria-activedescendant drives the
          // list), and a click back into the field is not "outside".
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onInteractOutside={(event) => {
            if (containerRef.current?.contains(event.target as Node | null)) event.preventDefault();
          }}
          className="max-h-64 w-[var(--radix-popover-trigger-width)] overflow-y-auto border-border-strong bg-card p-1"
        >
          <ul id={listId} role="listbox" aria-multiselectable={multiple || undefined}>
            {items.map((item, index) => {
              const isSelected = selectedSet.has(item.id);
              return (
                // clickable-ok: listbox option driven by the combobox input (aria-activedescendant); the input owns the keyboard
                <li
                  key={item.id}
                  id={`${listId}-option-${index}`}
                  role="option"
                  aria-selected={isSelected}
                  tabIndex={-1}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pick(item)}
                  // `mousemove`, NOT `mouseenter`: see the note on the mention
                  // picker's options in `MarkdownEditor` - a browser also fires
                  // `mouseenter` for an option that merely comes to sit under a
                  // pointer that has not moved, which would silently move the
                  // highlight (and Enter's target) onto a record the author
                  // never pointed at. `scripts/no-hover-highlight.test.ts`
                  // guards this.
                  onMouseMove={() => setActive(index)}
                  className={cn(
                    "flex cursor-pointer items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-sm",
                    touchTargetHeight,
                    index === active && "bg-hover",
                  )}
                >
                  <span className="truncate">{item.name}</span>
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                </li>
              );
            })}
          </ul>
          {!loading && !error && items.length === 0 && (
            <p className="px-2 py-1.5 text-sm text-muted-foreground">
              {query ? `No ${noun} matches "${query}".` : `No ${noun}s you can pick.`}
            </p>
          )}
          {error && (
            <QueryErrorState
              compact
              className="px-2 py-1.5"
              error={error.error}
              resource="the list"
              onRetry={error.retry}
            />
          )}
          {loading && <p className="px-2 py-1.5 text-sm text-muted-foreground">Loading…</p>}
          {hasMore && !loading && (
            <button
              type="button"
              className={cn(focusRing, touchTargetHeight, "w-full rounded-sm px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-hover")}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void load({ nextQuery: query, offset: items.length })}
            >
              Show more
            </button>
          )}
        </PopoverContent>
      )}
      </Popover>
    </div>
  );
};
