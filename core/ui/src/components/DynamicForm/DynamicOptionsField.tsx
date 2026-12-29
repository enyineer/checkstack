import React from "react";
import { ChevronDown } from "lucide-react";
import { cn, controlHeight, focusRing } from "../../utils";
import { selectTriggerClass } from "../Select";

import {
  Badge,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  SearchInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
} from "../../index";

import type { DynamicOptionsFieldProps, ResolverOption } from "./types";
import {
  mergeOptionPages,
  normalizeOptionsResult,
  searchesOnServer,
} from "./optionsResolvers.logic";

/** How long typing pauses before the server is asked (server-side search). */
const SERVER_SEARCH_DEBOUNCE_MS = 250;
import {
  getCleanDescription,
  NONE_SENTINEL,
  coerceNumberInput,
  selectPlaceholder,
} from "./utils";
import { QueryErrorState } from "../QueryErrorState";

/**
 * Field component for dynamically resolved options.
 * Fetches options using the specified resolver and renders a Select.
 * When searchable is true, shows a searchable dropdown with filter inside.
 */
export const DynamicOptionsField: React.FC<DynamicOptionsFieldProps> = ({
  id,
  label,
  description,
  value,
  isRequired,
  resolverName,
  dependsOn,
  searchable,
  optionsStyle,
  valueType,
  formValues,
  optionsResolvers,
  resolversDependencyKey,
  allowsUnlisted = false,
  onChange,
  onOptionsLoaded,
  invalid = false,
  errorId,
}) => {
  // Resolver options always carry STRING values, but a number/integer field
  // stores a NUMBER. Bridge both directions here: `valueString` is what option
  // matching and the Select compare against (so a stored 0 shows as selected),
  // and `emitValue` parses a picked option back to a number before emitting
  // (so the saved config passes the backend's z.number() schema). String
  // fields keep the raw pass-through.
  const isNumericValue = valueType === "number" || valueType === "integer";
  const valueString =
    value === undefined || value === null ? "" : String(value);
  const emitValue = (raw?: string): void => {
    if (raw === undefined) {
      onChange();
      return;
    }
    if (!isNumericValue) {
      onChange(raw);
      return;
    }
    onChange(coerceNumberInput({ raw, isInteger: valueType === "integer" }));
  };

  const [options, setOptions] = React.useState<ResolverOption[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [failure, setFailure] = React.useState<{ error: unknown; resource: string } | undefined>();
  // Counts "Try again", which runs the fetch effect once more.
  const [attempt, setAttempt] = React.useState(0);
  const retry = React.useCallback(() => setAttempt((count) => count + 1), []);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const listboxId = React.useId();
  const [catalogOpen, setCatalogOpen] = React.useState(false);
  // Paging / server-side search state (see `searchesOnServer`): set from the
  // FIRST page of the unfiltered list.
  const [serverSearch, setServerSearch] = React.useState(false);
  const [nextCursor, setNextCursor] = React.useState<string | undefined>();
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [searching, setSearching] = React.useState(false);

  // Use ref to store formValues to avoid re-renders when unrelated fields change
  const formValuesRef = React.useRef(formValues);
  formValuesRef.current = formValues;

  // Ref the resolvers too. A parent re-render (e.g. typing in ANOTHER field of
  // the same form) can hand down a new `optionsResolvers` object identity even
  // though the resolver for THIS field is unchanged. Reading it from a ref keeps
  // it out of the fetch effect's dependencies, so the field only re-fetches when
  // its resolver NAME or its declared `x-depends-on` values change - not on
  // every unrelated keystroke (which made the picker flash + re-fetch).
  const optionsResolversRef = React.useRef(optionsResolvers);
  optionsResolversRef.current = optionsResolvers;
  const onOptionsLoadedRef = React.useRef(onOptionsLoaded);
  onOptionsLoadedRef.current = onOptionsLoaded;

  // Build dependency values string for useEffect dependency tracking
  // Only includes the specific fields this resolver depends on
  const dependencyValues = React.useMemo(() => {
    if (!dependsOn || dependsOn.length === 0) return "";
    return dependsOn.map((key) => JSON.stringify(formValues[key])).join("|");
  }, [dependsOn, formValues]);

  // Labels seen so far: a server-side search narrows `options`, but the
  // selected value must keep its label. Another parent has its own labels.
  const seenLabels = React.useRef({ dependencyValues, labels: new Map<string, string>() });
  if (seenLabels.current.dependencyValues !== dependencyValues) {
    seenLabels.current = { dependencyValues, labels: new Map() };
  }

  // The value and the parent it was chosen for (another project's key, another
  // connection's id). A value that arrives together with its parent (an undo, a
  // loaded record) belongs to that parent.
  const chosenFor = React.useRef({ value: valueString, dependencyValues, listed: false });
  if (chosenFor.current.value !== valueString) {
    chosenFor.current = { value: valueString, dependencyValues, listed: false };
  }
  /** The first page of the list, and the parent it was loaded for. */
  const [loaded, setLoaded] = React.useState<
    { dependencyValues: string; items: readonly ResolverOption[] } | undefined
  >();
  /** Drop a value of the old parent that the new one does not have. */
  const settleValue = () => {
    if (loaded?.dependencyValues !== dependencyValues) return;
    const chosen = chosenFor.current;
    const listed =
      loaded.items.some((item) => item.value === chosen.value) ||
      seenLabels.current.labels.has(chosen.value);
    if (listed || chosen.dependencyValues === dependencyValues) {
      chosenFor.current = { ...chosen, dependencyValues, listed: chosen.listed || listed };
      return;
    }
    // An id that was typed by hand never was in the list: it stays.
    if (chosen.value === "" || (allowsUnlisted && !chosen.listed)) return;
    emitValue();
  };
  const settleValueRef = React.useRef(settleValue);
  settleValueRef.current = settleValue;
  // `formValues` too: two fields that clear themselves at the same moment both
  // start from the same form value, so the second would undo the first.
  React.useEffect(() => settleValueRef.current(), [
    loaded,
    dependencyValues,
    valueString,
    formValues,
  ]);

  React.useEffect(() => {
    const resolver = optionsResolversRef.current[resolverName];
    if (!resolver) {
      const error = new Error(`Resolver "${resolverName}" not found`);
      setFailure({ error, resource: "the options" });
      setLoading(false);
      onOptionsLoadedRef.current?.({ options: [], failure: { error, retry } });
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);
    setFailure(undefined);
    // Not the last parent's: its labels must not name this one's value.
    setOptions((shown) => (shown.length === 0 ? shown : []));

    // Use refs to get the current resolvers + form values without adding them
    // to the dependencies (see the refs above).
    resolver(formValuesRef.current, { signal: controller.signal })
      .then((raw) => {
        if (!cancelled) {
          const page = normalizeOptionsResult({ result: raw });
          setOptions(page.items);
          setServerSearch(searchesOnServer({ page }));
          setNextCursor(page.nextCursor);
          setSearchQuery("");
          setLoading(false);
          setLoaded({ dependencyValues, items: page.items });
          onOptionsLoadedRef.current?.({ options: page.items });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setFailure({ error, resource: "the options" });
          setLoading(false);
          onOptionsLoadedRef.current?.({
            options: [],
            failure: { error, retry },
          });
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
    // Re-fetch when the resolver NAME, this field's declared `x-depends-on`
    // values, or the EXTERNAL `resolversDependencyKey` change - the last covers
    // state a resolver closes over that is NOT in `formValues` (e.g. the health
    // check editor's sibling strategy config, which `x-depends-on` cannot name).
    // An unrelated field re-rendering the form still does NOT refetch (the
    // resolvers object identity is read via ref above, and the key is a stable
    // fingerprint the host memoizes).
  }, [resolverName, dependencyValues, resolversDependencyKey, attempt, retry]);

  // Server-side search: when the resolver reported a partial list, typing asks
  // the resolver (debounced, previous request aborted) instead of filtering
  // the first page locally.
  React.useEffect(() => {
    if (!serverSearch || !open) return;
    const resolver = optionsResolversRef.current[resolverName];
    if (!resolver) return;
    const controller = new AbortController();
    let cancelled = false;
    const timer = setTimeout(() => {
      setSearching(true);
      resolver(formValuesRef.current, {
        query: searchQuery.trim() || undefined,
        signal: controller.signal,
      })
        .then((raw) => {
          if (cancelled) return;
          const page = normalizeOptionsResult({ result: raw });
          setOptions(page.items);
          setNextCursor(page.nextCursor);
          setSearching(false);
        })
        .catch(() => {
          if (!cancelled) setSearching(false);
        });
    }, SERVER_SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [serverSearch, open, searchQuery, resolverName]);

  const loadMore = React.useCallback(() => {
    const resolver = optionsResolversRef.current[resolverName];
    if (!resolver || nextCursor === undefined) return;
    setLoadingMore(true);
    resolver(formValuesRef.current, {
      query: searchQuery.trim() || undefined,
      cursor: nextCursor,
    })
      .then((raw) => {
        const page = normalizeOptionsResult({ result: raw });
        setOptions((shown) => mergeOptionPages({ shown, next: page.items }));
        setNextCursor(page.nextCursor);
      })
      .catch((error: unknown) => setFailure({ error, resource: "more options" }))
      .finally(() => setLoadingMore(false));
  }, [resolverName, nextCursor, searchQuery]);

  // Filter options based on search query (server-side search already filtered)
  const filteredOptions = React.useMemo(() => {
    if (serverSearch || !searchable || !searchQuery.trim()) return options;
    const query = searchQuery.toLowerCase();
    return options.filter((opt) => opt.label.toLowerCase().includes(query));
  }, [options, searchQuery, searchable, serverSearch]);

  // Get the selected option label
  const selectedLabel = React.useMemo(() => {
    const { labels } = seenLabels.current;
    for (const opt of options) labels.set(opt.value, opt.label);
    return labels.get(valueString);
  }, [options, valueString]);
  /** Shown while no option is selected. A stored value nobody can name is not "nothing". */
  const unselectedText =
    valueString === "" ? selectPlaceholder(label) : "The saved choice is not in the list";

  const cleanDesc = getCleanDescription(description);
  // Loading and failed share the size and the opaque fill of the control they
  // stand in for, so nothing jumps when the options arrive.
  if (loading || failure) {
    return (
      <div
        id={id}
        role={failure ? undefined : "status"}
        className={cn(
          controlHeight,
          selectTriggerClass,
          "justify-start",
          failure && "h-auto min-h-8 border-destructive",
        )}
      >
        {failure ? (
          <QueryErrorState
            compact
            error={failure.error}
            resource={failure.resource}
            onRetry={retry}
            className="min-w-0 text-left"
          />
        ) : (
          <>
            <Spinner size="sm" className="text-muted-foreground" />
            <span className="text-muted-foreground">Loading options...</span>
          </>
        )}
      </div>
    );
  }

  // Catalog style: a trigger button + a browsable modal of cards showing each
  // option's label AND description, so the operator can tell options apart by
  // more than a one-word label (e.g. picking an AI skill). Falls back to the
  // loading/error chrome the Select style uses.
  if (optionsStyle === "catalog") {
    const selected = options.find((opt) => opt.value === valueString);
    return (
      <div>
          <button
            id={id}
            type="button"
            aria-invalid={invalid}
            aria-describedby={errorId}
            onClick={() => setCatalogOpen(true)}
            className={cn(
              focusRing, controlHeight, selectTriggerClass,
            )}
          >
            <span className={selected ? "" : "text-muted-foreground"}>
              {selected?.label ?? (valueString === "" ? `Choose ${label}` : unselectedText)}
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
          </button>
        <Dialog open={catalogOpen} onOpenChange={setCatalogOpen}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>Choose {label}</DialogTitle>
              {cleanDesc && <DialogDescription>{cleanDesc}</DialogDescription>}
            </DialogHeader>
            <div className="max-h-[60dvh] space-y-2 overflow-y-auto">
              {!isRequired && (
                <button
                  type="button"
                  onClick={() => {
                    emitValue();
                    setCatalogOpen(false);
                  }}
                  className={`w-full rounded-md border px-3 py-2 text-left text-sm text-muted-foreground hover:border-primary ${
                    valueString ? "" : "border-primary bg-hover"
                  }`}
                >
                  None
                </button>
              )}
              {options.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    emitValue(opt.value);
                    setCatalogOpen(false);
                  }}
                  className={`flex w-full flex-col gap-1 rounded-md border p-3 text-left transition-colors hover:border-primary ${
                    opt.value === valueString ? "border-primary bg-hover" : ""
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{opt.label}</span>
                    {opt.value === valueString && (
                      <Badge variant="secondary" className="ml-auto">
                        Selected
                      </Badge>
                    )}
                  </div>
                  {opt.description && (
                    <p className="text-sm text-muted-foreground">
                      {opt.description}
                    </p>
                  )}
                </button>
              ))}
              {options.length === 0 && (
                <p className="py-2 text-center text-sm text-muted-foreground">
                  No options available.
                </p>
              )}
            </div>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  // Render searchable dropdown with search inside
  if (
    searchable &&
    (options.length > 0 || searchQuery.trim() !== "")
  ) {
    return (
      <div>
        <div className="relative">
          <button
            id={id}
            type="button"
            aria-invalid={invalid}
            aria-describedby={errorId}
            // A dropdown, not a disclosure: combobox semantics (the popup is a listbox).
            role="combobox"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={listboxId}
            aria-label={`${label}: ${selectedLabel || "none selected"}`}
            onClick={() => setOpen(!open)}
            className={cn(
              focusRing, controlHeight, selectTriggerClass,
            )}
          >
            <span className={selectedLabel ? "" : "text-muted-foreground"}>
              {selectedLabel || unselectedText}
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
          </button>
          {open && (
            <div className="absolute z-[100] mt-1 w-full rounded-md border border-border bg-popover shadow-float">
              <div className="p-2 border-b border-border">
                <SearchInput
                  value={searchQuery}
                  onValueChange={setSearchQuery}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setOpen(false);
                      setSearchQuery("");
                    }
                  }}
                  what={label}
                  autoFocus
                />
              </div>
              <div
                id={listboxId}
                role="listbox"
                aria-label={label}
                className="max-h-60 overflow-y-auto p-1"
              >
                {filteredOptions.length === 0 ? (
                  <div className="py-2 px-3 text-sm text-muted-foreground text-center">
                    {searching ? "Searching..." : "No matching options"}
                  </div>
                ) : (
                  <>
                    {!isRequired && (
                      <button
                        type="button"
                        role="option"
                        aria-selected={!valueString}
                        onClick={() => {
                          emitValue();
                          setOpen(false);
                          setSearchQuery("");
                        }}
                        className={`w-full text-left px-3 py-1.5 text-sm rounded-sm hover:bg-accent hover:text-accent-foreground text-muted-foreground ${
                          valueString ? "" : "bg-accent text-accent-foreground"
                        }`}
                      >
                        None
                      </button>
                    )}
                    {filteredOptions.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        role="option"
                        aria-selected={opt.value === valueString}
                        onClick={() => {
                          emitValue(opt.value);
                          setOpen(false);
                          setSearchQuery("");
                        }}
                        className={`w-full text-left px-3 py-1.5 text-sm rounded-sm hover:bg-accent hover:text-accent-foreground ${
                          opt.value === valueString
                            ? "bg-accent text-accent-foreground"
                            : ""
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                    {nextCursor !== undefined && (
                      <button
                        type="button"
                        onClick={loadMore}
                        disabled={loadingMore}
                        className="w-full px-3 py-1.5 text-center text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground rounded-sm"
                      >
                        {loadingMore ? "Loading..." : "Load more"}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Regular dropdown
  return (
    <div>
      <div className="relative">
          <Select
            value={selectedLabel === undefined ? "" : valueString}
            onValueChange={(val) =>
              emitValue(val === NONE_SENTINEL ? undefined : val)
            }
            disabled={options.length === 0}
          >
            <SelectTrigger id={id} aria-invalid={invalid} aria-describedby={errorId}>
              <SelectValue
                placeholder={
                  options.length === 0 && valueString === ""
                    ? "No options available"
                    : unselectedText
                }
              />
            </SelectTrigger>
            <SelectContent>
              {!isRequired && (
                <SelectItem
                  value={NONE_SENTINEL}
                  className="text-muted-foreground"
                >
                  None
                </SelectItem>
              )}
              {options.map((opt) => (
                <SelectItem key={opt.value} value={opt.value} description={opt.description}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
      </div>
    </div>
  );
};
