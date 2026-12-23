import React from "react";
import { ChevronDown, ChevronRight, Plus, Search } from "lucide-react";
import { cn, focusRing, touchTargetHeight } from "../../utils";
import { useSeedFormOnOpen } from "../../hooks/useSeedFormOnOpen";
import { Badge } from "../Badge";
import { Button } from "../Button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../Dialog";
import { DynamicIcon, type IconName } from "../DynamicIcon";
import { Input } from "../Input";
import { Tabs } from "../Tabs";
import {
  displayOrderOf,
  groupStepTypeOptions,
  matchesStepTypeQuery,
  moveHighlight,
  settleHighlight,
  type StepTypeOptionBase,
} from "./step-type-picker.logic";

/** One thing the user can add: a step type, a trigger, a condition kind. */
export interface StepTypeOption extends StepTypeOptionBase {
  icon?: IconName;
  /** Small facts shown in the preview ("Plugin", "Produces", ...). */
  facts?: ReadonlyArray<{ label: string; value: string }>;
  /** Settings the option asks for, shown as "You will set". */
  fields?: ReadonlyArray<{
    name: string;
    description?: string;
    required?: boolean;
  }>;
}

/** A tab of the picker: its own list of options and texts. */
export interface StepTypePickerTab<T extends StepTypeOption = StepTypeOption> {
  id: string;
  label: string;
  searchPlaceholder: string;
  /** Shown when nothing in the tab matches. */
  emptyText: string;
  options: readonly T[];
}

export interface StepTypePickerProps<T extends StepTypeOption = StepTypeOption> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** One tab renders no tab strip. */
  tabs: readonly StepTypePickerTab<T>[];
  /** The tab shown whenever the dialog opens (default: the first). */
  defaultTab?: string;
  /** Called with the picked option; the dialog closes itself afterwards. */
  onPick: (option: T) => void;
  /**
   * Replaces the default text match (label, description, category and
   * keywords). Use it for ranking or fuzzy matching.
   */
  matchOption?: (args: { option: T; query: string; tabId: string }) => boolean;
  /** Narrows the options on top of the text match (e.g. "only for this target"). */
  narrow?: (args: { option: T; tabId: string }) => boolean;
  /** Content between the tab strip and the list, per tab (a target picker). */
  renderBeforeList?: (args: { tabId: string }) => React.ReactNode;
  /** Label of the preview pane's button. */
  pickLabel?: string;
}

/** Stable DOM id for an option (ids may contain dots and colons). */
const optionDomId = ({
  listId,
  tabId,
  optionId,
}: {
  listId: string;
  tabId: string;
  optionId: string;
}) => `${listId}-${tabId}-${optionId.replaceAll(/[^\w-]/g, "_")}`;

/**
 * Searchable, tabbed picker of what to add to a step list. Left: tabs, a
 * search box and the grouped options as an ARIA listbox. Right (from `md`): a
 * preview of the highlighted option and a button to add it.
 *
 * Keyboard: typing anywhere searches, Up / Down move the highlight (also from
 * the search box, which keeps focus and announces the highlight through
 * `aria-activedescendant`), Enter adds the highlighted option, Escape closes.
 * On narrow screens the preview hides and the list takes the full width.
 */
export function StepTypePicker<T extends StepTypeOption>({
  open,
  onOpenChange,
  title,
  description,
  tabs,
  defaultTab,
  onPick,
  matchOption,
  narrow,
  renderBeforeList,
  pickLabel = "Add",
}: StepTypePickerProps<T>): React.ReactElement {
  const initialTab = defaultTab ?? tabs[0]?.id ?? "";
  const [tab, setTab] = React.useState(initialTab);
  const [query, setQuery] = React.useState("");
  const [highlight, setHighlight] = React.useState<string | undefined>();
  const searchRef = React.useRef<HTMLInputElement>(null);
  const listId = React.useId();

  // Reopen clean on the default tab.
  useSeedFormOnOpen(open, () => {
    setTab(initialTab);
    setQuery("");
    setHighlight(undefined);
  });

  const optionsByTab = React.useMemo(
    () =>
      new Map(
        tabs.map((spec) => [
          spec.id,
          displayOrderOf(
            spec.options.filter(
              (option) =>
                (matchOption
                  ? matchOption({ option, query, tabId: spec.id })
                  : matchesStepTypeQuery({ option, query })) &&
                (narrow ? narrow({ option, tabId: spec.id }) : true),
            ),
          ),
        ]),
      ),
    [tabs, query, matchOption, narrow],
  );
  const activeSpec = tabs.find((spec) => spec.id === tab) ?? tabs[0];
  const options = optionsByTab.get(activeSpec?.id ?? "") ?? [];
  const ids = options.map((option) => option.id);
  const activeId = settleHighlight({ ids, current: highlight });
  const active = options.find((option) => option.id === activeId);

  // Keep the highlighted option in view while moving with the keyboard.
  const activeDomId =
    active && activeSpec
      ? optionDomId({ listId, tabId: activeSpec.id, optionId: active.id })
      : undefined;
  React.useEffect(() => {
    if (!activeDomId) return;
    document
      .querySelector(`#${CSS.escape(activeDomId)}`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [activeDomId]);

  const pick = (option: T | undefined) => {
    if (!option) return;
    onPick(option);
    onOpenChange(false);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const target = event.target as HTMLElement;
    const onTab = target.getAttribute("role") === "tab";
    // The tab strip uses the arrow keys (and Enter) itself.
    if (!onTab && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      setHighlight(
        moveHighlight({
          ids,
          current: activeId,
          delta: event.key === "ArrowDown" ? 1 : -1,
        }),
      );
      return;
    }
    if (
      event.key === "Enter" &&
      (target === searchRef.current || target.dataset.stepOption)
    ) {
      event.preventDefault();
      pick(active);
      return;
    }
    // Typing anywhere in the dialog searches.
    if (
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      target !== searchRef.current &&
      target.tagName !== "INPUT" &&
      target.tagName !== "TEXTAREA"
    ) {
      event.preventDefault();
      setQuery((current) => current + event.key);
      searchRef.current?.focus();
    }
  };

  const tabItems = tabs.map((spec) => ({
    id: spec.id,
    label: spec.label,
    count: query.trim()
      ? { total: optionsByTab.get(spec.id)?.length ?? 0 }
      : undefined,
  }));

  const groups = groupStepTypeOptions(options);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl" anchor="top" flush onKeyDown={onKeyDown}>
        <DialogHeader className="border-b border-border px-5 pt-5 pb-3">
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {/* A fixed-height row on desktop: the list and the preview each scroll
            inside it, so a long description never resizes the dialog. */}
        <div className="grid grid-cols-1 md:h-[min(68dvh,560px)] md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:grid-rows-[minmax(0,1fr)]">
          <div className="flex min-h-0 min-w-0 flex-col gap-3 p-4 md:border-r md:border-border">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchRef}
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={activeSpec?.searchPlaceholder}
                aria-label="Search"
                aria-controls={listId}
                aria-activedescendant={activeDomId}
                className="pl-9"
              />
            </div>
            {tabs.length > 1 && (
              <Tabs
                items={tabItems}
                activeTab={activeSpec?.id ?? ""}
                onTabChange={(next) => {
                  setTab(next);
                  setHighlight(undefined);
                }}
              />
            )}
            {activeSpec && renderBeforeList?.({ tabId: activeSpec.id })}
            <div
              id={listId}
              role="listbox"
              aria-label={activeSpec?.label}
              className="h-[min(52dvh,440px)] space-y-3 overflow-y-auto pr-1 md:h-auto md:min-h-0 md:flex-1"
            >
              {groups.length === 0 ? (
                <p className="px-1 py-6 text-center text-xs italic text-muted-foreground">
                  {activeSpec?.emptyText}
                </p>
              ) : (
                groups.map((group) => (
                  <div
                    key={group.category}
                    role="group"
                    aria-label={group.category}
                    className="space-y-1"
                  >
                    <p className="px-1 text-xs font-medium text-muted-foreground">
                      {group.category}
                    </p>
                    {group.options.map((option) => {
                      const isActive = option.id === activeId;
                      return (
                        <button
                          key={option.id}
                          id={optionDomId({
                            listId,
                            tabId: activeSpec?.id ?? "",
                            optionId: option.id,
                          })}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          tabIndex={-1}
                          data-step-option="true"
                          onMouseMove={() => {
                            if (!isActive) setHighlight(option.id);
                          }}
                          onFocus={() => setHighlight(option.id)}
                          onClick={() => pick(option)}
                          className={cn(
                            "flex w-full items-start gap-3 rounded-md border px-3 py-2 text-left transition-colors",
                            isActive
                              ? "border-primary/60 bg-accent text-accent-foreground"
                              : "border-transparent bg-card hover:bg-accent/60",
                          )}
                        >
                          {option.icon && (
                            <span className="mt-0.5 shrink-0 text-muted-foreground">
                              <DynamicIcon name={option.icon} className="h-4 w-4" />
                            </span>
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium">
                              {option.label}
                            </span>
                            {option.description && (
                              <span className="block truncate text-xs text-muted-foreground">
                                {option.description}
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </div>
          <StepTypePreview
            option={active}
            pickLabel={pickLabel}
            onPick={() => pick(active)}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Right pane: what the highlighted option does and what it will ask for. */
const StepTypePreview: React.FC<{
  option: StepTypeOption | undefined;
  pickLabel: string;
  onPick: () => void;
}> = ({ option, pickLabel, onPick }) => (
  <div
    className="hidden min-h-0 min-w-0 flex-col overflow-hidden bg-surface-inset p-5 md:flex"
    aria-live="polite"
  >
    {option ? (
      <>
        <div className="flex items-start gap-3">
          {option.icon && (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border bg-card">
              <DynamicIcon name={option.icon} className="h-4 w-4" />
            </span>
          )}
          <div className="min-w-0">
            <h3 className="text-base font-semibold">{option.label}</h3>
            <Badge variant="outline" className="mt-1 text-xs">
              {option.category}
            </Badge>
          </div>
        </div>
        <div className="mt-4 min-h-0 flex-1 space-y-4 overflow-y-auto text-sm">
          <p className="text-muted-foreground">
            {option.description ?? "No description available."}
          </p>
          {option.facts && option.facts.length > 0 && (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
              {option.facts.map((fact) => (
                <React.Fragment key={fact.label}>
                  <dt className="text-muted-foreground">{fact.label}</dt>
                  <dd className="truncate font-mono">{fact.value}</dd>
                </React.Fragment>
              ))}
            </dl>
          )}
          {option.fields && option.fields.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">You will set</p>
              <ul className="space-y-1.5">
                {option.fields.slice(0, 8).map((field) => (
                  <li key={field.name} className="text-xs">
                    <span className="font-medium">{field.name}</span>
                    {field.required && (
                      <span className="text-muted-foreground"> (required)</span>
                    )}
                    {field.description && (
                      <span className="block text-muted-foreground">
                        {field.description}
                      </span>
                    )}
                  </li>
                ))}
                {option.fields.length > 8 && (
                  <li className="text-xs text-muted-foreground">
                    and {option.fields.length - 8} more
                  </li>
                )}
              </ul>
            </div>
          )}
        </div>
        <div className="mt-4 flex justify-end">
          <Button type="button" size="sm" onClick={onPick}>
            <Plus className="mr-1 h-4 w-4" />
            {pickLabel}
          </Button>
        </div>
      </>
    ) : (
      <p className="m-auto text-xs italic text-muted-foreground">
        Highlight an option to see what it does.
      </p>
    )}
  </div>
);

/**
 * A collapsible row for the narrowing controls hosts put above the list (a
 * "pick the systems first" disclosure). Keeps the disclosure markup and its
 * ARIA wiring in one place.
 */
export const StepTypePickerDisclosure: React.FC<{
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
}> = ({ label, open, onOpenChange, children }) => {
  const panelId = React.useId();
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => onOpenChange(!open)}
        className={cn("flex items-center gap-1 rounded-sm text-xs font-medium text-muted-foreground hover:text-foreground", focusRing, touchTargetHeight)}
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5" />
        )}
        {label}
      </button>
      {open && (
        <div id={panelId} className="mt-2 max-h-[40dvh] overflow-y-auto">
          {children}
        </div>
      )}
    </div>
  );
};
