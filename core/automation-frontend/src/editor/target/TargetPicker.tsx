import React from "react";
import { Check, Crosshair, Search, X } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  AutomationApi,
  isSubjectTarget,
  type PreviewTargetResult,
  type Target,
  type TargetDimension,
  type TargetOption,
} from "@checkstack/automation-common";
import {
  Button,
  Input,
  SegmentedControl,
  cn,
  useDebouncedValue,
} from "@checkstack/ui";
import {
  TARGET_DIMENSION_META,
  TARGET_DIMENSION_ORDER,
  hasInclude,
  previewChipText,
  setSubjectTarget,
  SUBJECT_TARGET_LABEL,
  targetIds,
  toggleTargetId,
  type TargetMode,
  type TargetNameLookup,
} from "../outcomes.logic";
import { moveHighlight, settleHighlight } from "../add-dialog.logic";
import { useTargetNames } from "./TargetNamesContext";

/** Search results for the active dimension, as the view shows them. */
export interface TargetOptionsState {
  loading: boolean;
  /** False when no plugin provides the dimension on this instance. */
  available: boolean;
  message?: string;
  options: readonly TargetOption[];
}

/** The live preview, as the view shows it. */
export interface TargetPreviewState {
  loading: boolean;
  result?: PreviewTargetResult;
  error?: string;
}

export interface TargetPickerViewProps {
  /** Accessible name of the whole picker, e.g. "Which systems". */
  label: string;
  value: Target | undefined;
  /** Absent, or `disabled`, renders read-only chips without edit controls. */
  onChange?: (next: Target | undefined) => void;
  disabled?: boolean;
  /** Dimensions offered (the outcome's own); others are not shown as tabs. */
  dimensions: readonly TargetDimension[];
  activeDimension: TargetDimension;
  onActiveDimensionChange: (dimension: TargetDimension) => void;
  query: string;
  onQueryChange: (query: string) => void;
  options: TargetOptionsState;
  nameOf: TargetNameLookup;
  /** Undefined hides the preview chip (e.g. in the Add dialog header). */
  preview?: TargetPreviewState;
  /** One-line hint under the label. */
  hint?: string;
  /**
   * Offer "This run's system" as the first choice (conditions only, never
   * triggers). `available: false` shows it disabled with `reason`.
   */
  subject?: SubjectChoice;
}

/** The "This run's system" choice of a condition's target. */
export interface SubjectChoice {
  available: boolean;
  reason?: string;
}

/** Stable DOM id for an option (ids may contain any character). */
const optionDomId = ({ listId, id }: { listId: string; id: string }) =>
  `${listId}-${id.replaceAll(/[^\w-]/g, "_")}`;

/**
 * Pick the systems an outcome is about: chips of what is selected (grouped by
 * dimension, environments as "Limit to environments"), an "Exclude..."
 * section, and a search over the active dimension. Read-only when there is no
 * `onChange` or it is `disabled`.
 *
 * Keyboard: Up / Down in the search box move through the results, Enter adds
 * or removes the highlighted one. Each chip has its own remove button.
 */
export const TargetPickerView: React.FC<TargetPickerViewProps> = ({
  label,
  value,
  onChange,
  disabled,
  dimensions,
  activeDimension,
  onActiveDimensionChange,
  query,
  onQueryChange,
  options,
  nameOf,
  preview,
  hint,
  subject,
}) => {
  const editable = Boolean(onChange) && !disabled;
  const subjectOn = isSubjectTarget(value);
  const [mode, setMode] = React.useState<TargetMode>("include");
  const hasExclude = TARGET_DIMENSION_ORDER.some(
    (dimension) => targetIds({ target: value, dimension, mode: "exclude" }).length > 0,
  );
  const [excludeOpen, setExcludeOpen] = React.useState(hasExclude);
  const [highlight, setHighlight] = React.useState<string | undefined>();
  const groupId = React.useId();
  const listId = `${groupId}-options`;

  const ids = options.options.map((option) => option.id);
  const activeId = settleHighlight({ ids, current: highlight });
  const selectedInMode = new Set(
    targetIds({ target: value, dimension: activeDimension, mode }),
  );

  const toggle = ({
    dimension,
    id,
    inMode,
  }: {
    dimension: TargetDimension;
    id: string;
    inMode: TargetMode;
  }) => {
    if (!editable || !onChange) return;
    onChange(toggleTargetId({ target: value, dimension, id, mode: inMode }));
  };

  const onSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      // Keep the surrounding dialog from moving its own highlight.
      event.preventDefault();
      event.stopPropagation();
      setHighlight(
        moveHighlight({ ids, current: activeId, delta: event.key === "ArrowDown" ? 1 : -1 }),
      );
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      if (activeId) toggle({ dimension: activeDimension, id: activeId, inMode: mode });
    }
  };

  const meta = TARGET_DIMENSION_META[activeDimension];

  return (
    <div
      role="group"
      aria-labelledby={`${groupId}-label`}
      className="space-y-3 rounded-md border border-border bg-card p-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p id={`${groupId}-label`} className="text-xs font-medium">
            {label}
          </p>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
        {preview && <TargetPreviewChip preview={preview} target={value} />}
      </div>

      {subject && (
        <SubjectChip
          on={subjectOn}
          choice={subject}
          editable={editable}
          onToggle={(on) => onChange?.(setSubjectTarget({ target: value, on }))}
        />
      )}
      <TargetChips
        value={value}
        mode="include"
        hideEmpty={subjectOn}
        nameOf={nameOf}
        editable={editable}
        onRemove={({ dimension, id }) => toggle({ dimension, id, inMode: "include" })}
      />
      {(excludeOpen || hasExclude) && (
        <div className="space-y-1.5 rounded border border-border bg-surface-inset p-2">
          <p className="text-xs font-medium">Exclude</p>
          <TargetChips
            value={value}
            mode="exclude"
            nameOf={nameOf}
            editable={editable}
            emptyText="Nothing excluded. Switch Add to Exclude and pick what to leave out."
            onRemove={({ dimension, id }) => toggle({ dimension, id, inMode: "exclude" })}
          />
        </div>
      )}

      {subjectOn && preview?.result?.subject?.summary && (
        <p className="text-xs text-muted-foreground" role="note">
          {preview.result.subject.summary}
        </p>
      )}
      {preview?.result && preview.result.issues.length > 0 && (
        <ul className="space-y-0.5 text-xs text-destructive" aria-label="Target problems">
          {preview.result.issues.map((issue) => (
            <li key={`${issue.path.join(".")}:${issue.message}`}>{issue.message}</li>
          ))}
        </ul>
      )}

      {editable && (
        <div className="space-y-2 border-t border-border pt-3">
          <div className="flex flex-wrap items-center gap-2">
            {dimensions.length > 1 && (
              <SegmentedControl
                size="sm"
                ariaLabel="Select by"
                value={activeDimension}
                onValueChange={(next) => {
                  onActiveDimensionChange(next);
                  setHighlight(undefined);
                }}
                options={dimensions.map((dimension) => ({
                  value: dimension,
                  label: TARGET_DIMENSION_META[dimension].label,
                }))}
              />
            )}
            {excludeOpen || hasExclude ? (
              <SegmentedControl
                size="sm"
                ariaLabel="Add to"
                value={mode}
                onValueChange={setMode}
                options={[
                  { value: "include", label: "Include" },
                  { value: "exclude", label: "Exclude" },
                ]}
              />
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={() => {
                  setExcludeOpen(true);
                  setMode("exclude");
                }}
              >
                Exclude...
              </Button>
            )}
          </div>
          {activeDimension === "environments" && (
            <p className="text-xs text-muted-foreground">
              Environments limit the other choices to these environments. Alone
              they select every system linked to them.
            </p>
          )}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => {
                onQueryChange(event.target.value);
                setHighlight(undefined);
              }}
              onKeyDown={onSearchKeyDown}
              placeholder={meta.searchPlaceholder}
              aria-label={meta.searchPlaceholder}
              aria-controls={listId}
              aria-activedescendant={
                activeId ? optionDomId({ listId, id: activeId }) : undefined
              }
              className="h-8 pl-9 text-xs"
            />
          </div>
          <div
            id={listId}
            role="listbox"
            aria-multiselectable="true"
            aria-label={`${meta.label} to ${mode === "include" ? "include" : "exclude"}`}
            className="max-h-48 space-y-0.5 overflow-y-auto"
          >
            {options.loading && options.options.length === 0 ? (
              <p className="px-2 py-2 text-xs italic text-muted-foreground">Searching...</p>
            ) : options.available === false ? (
              <p className="px-2 py-2 text-xs italic text-muted-foreground">
                {options.message ?? `No plugin on this instance provides ${meta.plural}.`}
              </p>
            ) : options.options.length === 0 ? (
              <p className="px-2 py-2 text-xs italic text-muted-foreground">
                {options.message ?? `No matching ${meta.plural}.`}
              </p>
            ) : (
              options.options.map((option) => {
                const isActive = option.id === activeId;
                const isSelected = selectedInMode.has(option.id);
                return (
                  <button
                    key={option.id}
                    id={optionDomId({ listId, id: option.id })}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    tabIndex={-1}
                    onMouseMove={() => {
                      if (!isActive) setHighlight(option.id);
                    }}
                    onClick={() =>
                      toggle({ dimension: activeDimension, id: option.id, inMode: mode })
                    }
                    className={cn(
                      "flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs transition-colors",
                      isActive ? "bg-accent text-accent-foreground" : "hover:bg-accent/60",
                    )}
                  >
                    <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                      {isSelected && <Check className="h-3.5 w-3.5" />}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{option.name}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/** The selected ids of one part (include or exclude), grouped by dimension. */
const TargetChips: React.FC<{
  value: Target | undefined;
  mode: TargetMode;
  nameOf: TargetNameLookup;
  editable: boolean;
  emptyText?: string;
  /** Render nothing when empty (the subject chip already says what is picked). */
  hideEmpty?: boolean;
  onRemove: (input: { dimension: TargetDimension; id: string }) => void;
}> = ({ value, mode, nameOf, editable, emptyText, hideEmpty, onRemove }) => {
  const groups = TARGET_DIMENSION_ORDER.map((dimension) => ({
    dimension,
    ids: targetIds({ target: value, dimension, mode }),
  })).filter((group) => group.ids.length > 0);
  if (groups.length === 0) {
    if (hideEmpty) return null;
    return (
      <p className="text-xs italic text-muted-foreground">
        {emptyText ??
          (editable ? "Nothing picked yet. Search below to add." : "No target.")}
      </p>
    );
  }
  return (
    <div className="space-y-1.5">
      {groups.map(({ dimension, ids }) => (
        <div key={dimension} className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">
            {mode === "include"
              ? TARGET_DIMENSION_META[dimension].heading
              : TARGET_DIMENSION_META[dimension].label}
          </span>
          <ul className="flex flex-wrap gap-1" aria-label={TARGET_DIMENSION_META[dimension].heading}>
            {ids.map((id) => {
              const name = nameOf({ dimension, id }) ?? id;
              return (
                <li
                  key={id}
                  className="inline-flex max-w-full items-center gap-1 rounded border border-border bg-card px-2 py-0.5 text-xs"
                >
                  <span className="truncate" title={name === id ? id : `${name} (${id})`}>
                    {name}
                  </span>
                  {editable && (
                    <button
                      type="button"
                      aria-label={`Remove ${name}`}
                      onClick={() => onRemove({ dimension, id })}
                      className="rounded text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
};

/**
 * "This run's system": the first choice of a condition's target. A toggle
 * button (pressed when selected); disabled, with the reason, when the
 * automation never has a system.
 */
const SubjectChip: React.FC<{
  on: boolean;
  choice: SubjectChoice;
  editable: boolean;
  onToggle: (on: boolean) => void;
}> = ({ on, choice, editable, onToggle }) => {
  const blocked = !choice.available && !on;
  return (
    <div className="space-y-1">
      <button
        type="button"
        aria-pressed={on}
        disabled={!editable || blocked}
        title={blocked ? choice.reason : undefined}
        onClick={() => onToggle(!on)}
        className={cn(
          "inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-xs",
          on
            ? "border-primary bg-primary text-primary-foreground"
            : "border-border bg-card text-foreground hover:bg-accent",
          (blocked || !editable) && "cursor-not-allowed opacity-60",
        )}
      >
        <Crosshair className="h-3 w-3" />
        {SUBJECT_TARGET_LABEL}
        {on && editable && <X className="h-3 w-3" aria-hidden />}
      </button>
      {on && (
        <p className="text-xs text-muted-foreground">
          The systems each run is about. Environments still narrow it and
          Exclude leaves systems out.
        </p>
      )}
      {!choice.available && choice.reason && (
        <p className={cn("text-xs", on ? "text-destructive" : "text-muted-foreground")}>
          {choice.reason}
        </p>
      )}
    </div>
  );
};

/** "Matches 14 systems · 2 hidden", announced politely as it updates. */
const TargetPreviewChip: React.FC<{
  preview: TargetPreviewState;
  target: Target | undefined;
}> = ({ preview, target }) => {
  let text: string;
  if (!hasInclude(target)) text = "Pick at least one to include";
  else if (preview.error) text = "Preview unavailable";
  else if (preview.loading && !preview.result) text = "Checking...";
  else if (preview.result) {
    text = previewChipText(preview.result) ?? preview.result.message ?? "No target provider";
  } else text = "Checking...";
  const invalid = (preview.result?.issues.length ?? 0) > 0;
  return (
    <span
      role="status"
      aria-live="polite"
      title={preview.error ?? preview.result?.message}
      className={cn(
        "inline-flex shrink-0 items-center rounded border bg-surface-inset px-2 py-0.5 text-xs",
        invalid ? "border-destructive text-destructive" : "border-border text-muted-foreground",
      )}
    >
      {text}
    </span>
  );
};

export interface TargetPickerProps {
  label: string;
  value: Target | undefined;
  onChange?: (next: Target | undefined) => void;
  disabled?: boolean;
  /** Dimensions the outcome supports. */
  dimensions: readonly TargetDimension[];
  /** Outcome the target is for; the preview then validates against it. */
  outcomeId?: string;
  /** Show the live "Matches N systems" chip. */
  showPreview?: boolean;
  hint?: string;
  /** Offer "This run's system" (conditions only). */
  subject?: SubjectChoice;
  /**
   * The example run's subject systems: the preview of "This run's system"
   * then shows what it resolved to in that run.
   */
  subjectSystems?: readonly string[];
}

const SEARCH_LIMIT = 20;

/**
 * The connected picker: searches with `automation.searchTargetOptions` (the
 * backend returns only what the caller can read) and previews with
 * `automation.previewTarget`, both debounced.
 */
export const TargetPicker: React.FC<TargetPickerProps> = ({
  label,
  value,
  onChange,
  disabled,
  dimensions,
  outcomeId,
  showPreview,
  hint,
  subject,
  subjectSystems,
}) => {
  const client = usePluginClient(AutomationApi);
  const offered = dimensions.length > 0 ? dimensions : TARGET_DIMENSION_ORDER;
  const [activeDimension, setActiveDimension] = React.useState<TargetDimension>(
    () => offered[0] ?? "systems",
  );
  const dimension = offered.includes(activeDimension) ? activeDimension : (offered[0] ?? "systems");
  const [query, setQuery] = React.useState("");
  const debouncedQuery = useDebouncedValue(query, 250);
  const editable = Boolean(onChange) && !disabled;

  const search = client.searchTargetOptions.useGatedQuery(
    { dimension, query: debouncedQuery, limit: SEARCH_LIMIT },
    { enabled: editable },
  );

  // Every name seen so far (search results included), so a chip keeps its
  // name after the search moves on.
  const namesRef = React.useRef(new Map<string, string>());
  const remember = (d: TargetDimension, options: readonly TargetOption[] | undefined) => {
    for (const option of options ?? []) namesRef.current.set(`${d}:${option.id}`, option.name);
  };
  const searchData = search.state === "ready" ? search.data : undefined;
  remember(dimension, searchData?.options);
  // Systems in the preview carry names too.
  const debouncedTarget = useDebouncedValue(value, 400);
  const previewEnabled = Boolean(showPreview) && hasInclude(debouncedTarget);
  const preview = client.previewTarget.useGatedQuery(
    {
      target: debouncedTarget ?? {},
      outcomeId,
      ...(isSubjectTarget(debouncedTarget) && subjectSystems !== undefined
        ? { subjectSystems: [...subjectSystems] }
        : {}),
    },
    { enabled: previewEnabled },
  );
  const previewData = preview.state === "ready" ? preview.data : undefined;
  remember("systems", previewData?.systems);
  for (const part of previewData?.dimensions ?? []) remember(part.dimension, part.names);

  const sharedNames = useTargetNames();
  const nameOf = React.useCallback<TargetNameLookup>(
    ({ dimension: d, id }) =>
      namesRef.current.get(`${d}:${id}`) ?? sharedNames({ dimension: d, id }),
    [sharedNames],
  );

  return (
    <TargetPickerView
      label={label}
      hint={hint}
      subject={subject}
      value={value}
      onChange={onChange}
      disabled={disabled}
      dimensions={offered}
      activeDimension={dimension}
      onActiveDimensionChange={(next) => {
        setActiveDimension(next);
        setQuery("");
      }}
      query={query}
      onQueryChange={setQuery}
      options={{
        loading: search.state === "loading",
        // A failed or denied search is not "no options": say why instead.
        available:
          search.state === "error" || search.state === "denied"
            ? false
            : (searchData?.available ?? true),
        message:
          search.state === "error"
            ? `Options could not be loaded: ${search.error.message}`
            : search.state === "denied"
              ? "You are not allowed to search these targets."
              : searchData?.message,
        options: searchData?.options ?? [],
      }}
      nameOf={nameOf}
      preview={
        showPreview
          ? {
              loading: preview.isFetching || value !== debouncedTarget,
              result: previewData,
              error:
                preview.state === "error"
                  ? preview.error.message
                  : preview.state === "denied"
                    ? "You are not allowed to preview this target."
                    : undefined,
            }
          : undefined
      }
    />
  );
};
