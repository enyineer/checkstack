import React from "react";
import { ChevronDown, ChevronRight, Plus, Search } from "lucide-react";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DynamicIcon,
  Input,
  Tabs,
  cn,
  useSeedFormOnOpen,
} from "@checkstack/ui";
import type { Target, TargetDimension } from "@checkstack/automation-common";
import { useAutomationRegistry } from "./registry-context";
import { TargetPicker } from "./target/TargetPicker";
import { allOutcomeDimensions, hasInclude } from "./outcomes.logic";
import {
  outcomeTargetFilter,
  defaultTabFor,
  displayOrder,
  groupAddItems,
  moveHighlight,
  settleHighlight,
  tabsForAddPoint,
  visibleAddItems,
  type AddItem,
  type AddItemFilter,
  type AddItemSourceContext,
  type AddPayload,
  type AddPoint,
  type AddTabId,
} from "./add-dialog.logic";

const DIALOG_TITLE: Record<AddPoint, string> = {
  triggers: "Add trigger",
  conditions: "Add condition",
  actions: "Add step",
};

const DIALOG_DESCRIPTION: Record<AddPoint, string> = {
  triggers:
    "Pick what starts this automation. Outcomes are about your systems; Advanced: events lists every raw event.",
  conditions: "Pick a check that must hold before the actions run.",
  actions: "Pick an action, a building block, or a condition step.",
};

export interface AddItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where the dialog was opened; decides the tabs and the preselected one. */
  addPoint: AddPoint;
  /** Called with the picked item; the dialog closes itself afterwards. */
  onAdd: (payload: AddPayload) => void;
  /** Extra narrowing on top of the target-first filter. */
  filters?: readonly AddItemFilter[];
  /**
   * Renders the optional target-first picker of the Outcomes tab. Injected
   * so tests can render the dialog without the RPC client.
   */
  renderTargetPicker?: (props: {
    value: Target | undefined;
    onChange: (next: Target | undefined) => void;
    dimensions: readonly TargetDimension[];
  }) => React.ReactNode;
}

/** The connected target picker, compact, without the live preview. */
const defaultRenderTargetPicker: NonNullable<AddItemDialogProps["renderTargetPicker"]> = ({
  value,
  onChange,
  dimensions,
}) => (
  <TargetPicker
    label="About (optional)"
    hint="Pick systems first to see only the outcomes that apply to them."
    value={value}
    onChange={onChange}
    dimensions={dimensions}
  />
);

/** Stable DOM id for an option (ids may contain dots and colons). */
const optionDomId = ({ listId, item }: { listId: string; item: AddItem }) =>
  `${listId}-${item.tab}-${item.id.replaceAll(/[^\w-]/g, "_")}`;

/**
 * The editor's single Add dialog, opened from every add point with the right
 * tab preselected. Left: tabs, search and the grouped list. Right: a preview
 * of the highlighted item with its help text and an Add button.
 *
 * Keyboard: typing goes to the search box, Up / Down move the highlight
 * (from the search box too), Enter adds the highlighted item.
 */
export const AddItemDialog: React.FC<AddItemDialogProps> = (props) => {
  const { triggers, actions, outcomes } = useAutomationRegistry();
  return (
    <AddItemDialogView {...props} triggers={triggers} actions={actions} outcomes={outcomes} />
  );
};

/** The dialog itself, fed the registry catalogue (rendered directly in tests). */
export const AddItemDialogView: React.FC<
  AddItemDialogProps & AddItemSourceContext
> = ({
  open,
  onOpenChange,
  addPoint,
  onAdd,
  filters,
  triggers,
  actions,
  outcomes,
  renderTargetPicker = defaultRenderTargetPicker,
}) => {
  const context = React.useMemo(
    () => ({ triggers, actions, outcomes, addPoint }),
    [triggers, actions, outcomes, addPoint],
  );
  const tabs = React.useMemo(() => tabsForAddPoint({ addPoint, context }), [addPoint, context]);
  const [tab, setTab] = React.useState<AddTabId>(() => defaultTabFor({ addPoint, context }));
  // Optional target-first filter of the Outcomes tab; carried into the item.
  const [target, setTarget] = React.useState<Target | undefined>();
  const [targetOpen, setTargetOpen] = React.useState(false);
  const outcomeDimensions = React.useMemo(
    () => allOutcomeDimensions(triggers, outcomes),
    [triggers, outcomes],
  );
  const [query, setQuery] = React.useState("");
  const [highlight, setHighlight] = React.useState<string | undefined>();
  const searchRef = React.useRef<HTMLInputElement>(null);
  const listId = React.useId();

  // Reopen clean on the add point's own tab.
  useSeedFormOnOpen(open, () => {
    setTab(defaultTabFor({ addPoint, context }));
    setQuery("");
    setHighlight(undefined);
    setTarget(undefined);
    setTargetOpen(false);
  });

  const allFilters = React.useMemo(
    () => [...(filters ?? []), outcomeTargetFilter(target)],
    [filters, target],
  );
  const itemsByTab = React.useMemo(
    () =>
      new Map(
        tabs.map((spec) => [
          spec.id,
          displayOrder(
            visibleAddItems({ tab: spec.id, context, query, filters: allFilters }),
          ),
        ]),
      ),
    [tabs, context, query, allFilters],
  );
  const items = itemsByTab.get(tab) ?? [];
  const ids = items.map((item) => item.id);
  const activeId = settleHighlight({ ids, current: highlight });
  const active = items.find((item) => item.id === activeId);
  const activeSpec = tabs.find((spec) => spec.id === tab) ?? tabs[0];

  // Keep the highlighted option in view while moving with the keyboard.
  const activeDomId = active ? optionDomId({ listId, item: active }) : undefined;
  React.useEffect(() => {
    if (!activeDomId) return;
    document
      .querySelector(`#${CSS.escape(activeDomId)}`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [activeDomId]);

  const add = (item: AddItem | undefined) => {
    if (!item) return;
    const payload = item.payload;
    // An outcome picked target-first starts with that target.
    if (
      hasInclude(target) &&
      (payload.type === "outcome-trigger" || payload.type === "outcome-condition")
    ) {
      onAdd({ ...payload, target });
    } else onAdd(payload);
    onOpenChange(false);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const target = event.target as HTMLElement;
    const onTab = target.getAttribute("role") === "tab";
    // The tab strip uses the arrow keys (and Enter) itself.
    if (!onTab && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      setHighlight(
        moveHighlight({ ids, current: activeId, delta: event.key === "ArrowDown" ? 1 : -1 }),
      );
      return;
    }
    if (event.key === "Enter" && (target === searchRef.current || target.dataset.addOption)) {
      event.preventDefault();
      add(active);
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
    count: query.trim() ? { total: itemsByTab.get(spec.id)?.length ?? 0 } : undefined,
  }));

  const groups = groupAddItems(items);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl" anchor="top" flush onKeyDown={onKeyDown}>
        <DialogHeader className="border-b border-border px-5 pt-5 pb-3">
          <DialogTitle>{DIALOG_TITLE[addPoint]}</DialogTitle>
          <DialogDescription>{DIALOG_DESCRIPTION[addPoint]}</DialogDescription>
        </DialogHeader>
        {/* A fixed-height row on desktop: the list and the detail pane each scroll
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
                activeTab={tab}
                onTabChange={(next) => {
                  setTab(next as AddTabId);
                  setHighlight(undefined);
                }}
              />
            )}
            {tab === "outcomes" && outcomeDimensions.length > 0 && (
              <div>
                <button
                  type="button"
                  aria-expanded={targetOpen}
                  aria-controls={`${listId}-target`}
                  onClick={() => setTargetOpen((current) => !current)}
                  className="flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  {targetOpen ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  {hasInclude(target)
                    ? "Only outcomes for the picked target"
                    : "Pick the systems first (optional)"}
                </button>
                {targetOpen && (
                  <div id={`${listId}-target`} className="mt-2 max-h-[40dvh] overflow-y-auto">
                    {renderTargetPicker({
                      value: target,
                      onChange: (next) => {
                        setTarget(next);
                        setHighlight(undefined);
                      },
                      dimensions: outcomeDimensions,
                    })}
                  </div>
                )}
              </div>
            )}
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
                  <div key={group.category} role="group" aria-label={group.category} className="space-y-1">
                    <p className="px-1 text-xs font-medium text-muted-foreground">
                      {group.category}
                    </p>
                    {group.items.map((item) => {
                      const isActive = item.id === activeId;
                      return (
                        <button
                          key={item.id}
                          id={optionDomId({ listId, item })}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          tabIndex={-1}
                          data-add-option="true"
                          onMouseMove={() => {
                            if (!isActive) setHighlight(item.id);
                          }}
                          onFocus={() => setHighlight(item.id)}
                          onClick={() => add(item)}
                          className={cn(
                            "flex w-full items-start gap-3 rounded-md border px-3 py-2 text-left transition-colors",
                            isActive
                              ? "border-primary/60 bg-accent text-accent-foreground"
                              : "border-transparent bg-card hover:bg-accent/60",
                          )}
                        >
                          <span className="mt-0.5 shrink-0 text-muted-foreground">
                            <DynamicIcon name={item.icon} className="h-4 w-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium">{item.label}</span>
                            {item.description && (
                              <span className="block truncate text-xs text-muted-foreground">
                                {item.description}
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
          <AddItemPreview item={active} onAdd={() => add(active)} />
        </div>
      </DialogContent>
    </Dialog>
  );
};

/** Right pane: what the highlighted item does and what it will ask for. */
const AddItemPreview: React.FC<{ item: AddItem | undefined; onAdd: () => void }> = ({
  item,
  onAdd,
}) => (
  <div className="hidden min-h-0 min-w-0 flex-col overflow-hidden bg-surface-inset p-5 md:flex" aria-live="polite">
    {item ? (
      <>
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border bg-card">
            <DynamicIcon name={item.icon} className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h3 className="text-base font-semibold">{item.label}</h3>
            <Badge variant="outline" className="mt-1 text-xs">
              {item.category}
            </Badge>
          </div>
        </div>
        <div className="mt-4 min-h-0 flex-1 space-y-4 overflow-y-auto text-sm">
          <p className="text-muted-foreground">
            {item.description ?? "No description available."}
          </p>
          {item.facts.length > 0 && (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
              {item.facts.map((fact) => (
                <React.Fragment key={fact.label}>
                  <dt className="text-muted-foreground">{fact.label}</dt>
                  <dd className="truncate font-mono">{fact.value}</dd>
                </React.Fragment>
              ))}
            </dl>
          )}
          {item.fields.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">You will set</p>
              <ul className="space-y-1.5">
                {item.fields.slice(0, 8).map((field) => (
                  <li key={field.name} className="text-xs">
                    <span className="font-medium">{field.name}</span>
                    {field.required && <span className="text-muted-foreground"> (required)</span>}
                    {field.description && (
                      <span className="block text-muted-foreground">{field.description}</span>
                    )}
                  </li>
                ))}
                {item.fields.length > 8 && (
                  <li className="text-xs text-muted-foreground">
                    and {item.fields.length - 8} more
                  </li>
                )}
              </ul>
            </div>
          )}
        </div>
        <div className="mt-4 flex justify-end">
          <Button type="button" size="sm" onClick={onAdd}>
            <Plus className="mr-1 h-4 w-4" />
            Add
          </Button>
        </div>
      </>
    ) : (
      <p className="m-auto text-xs italic text-muted-foreground">
        Highlight an item to see what it does.
      </p>
    )}
  </div>
);

/**
 * The "+ Add ..." button of an add point, with its dialog. Outline, small,
 * leading plus, the same at every add point.
 */
export const AddItemButton: React.FC<{
  label: string;
  addPoint: AddPoint;
  disabled?: boolean;
  onAdd: (payload: AddPayload) => void;
}> = ({ label, addPoint, disabled, onAdd }) => {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={disabled}
        className="h-7 text-xs"
        onClick={() => setOpen(true)}
      >
        <Plus className="mr-1 h-3 w-3" />
        {label}
      </Button>
      <AddItemDialog open={open} onOpenChange={setOpen} addPoint={addPoint} onAdd={onAdd} />
    </>
  );
};
