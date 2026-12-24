import { GIT_MANAGED_LABEL } from "@checkstack/gitops-frontend";
import { useMemo, useState } from "react";
import {
  Chip,
  ListboxOption,
  Popover,
  PopoverTrigger,
  PopoverContent,
  SearchInput,
} from "@checkstack/ui";
import { ChevronDown, Plus } from "lucide-react";

export interface MembershipItem {
  id: string;
  label: string;
}

export interface MembershipChipsProps {
  /** Singular/plural noun for the count pill + a11y (e.g. system/systems). */
  noun: { one: string; many: string };
  /** Currently-assigned members. */
  assigned: MembershipItem[];
  /** The text of the pill when it is not the count ("+11 more"). */
  triggerText?: string;
  /** Items still addable (caller pre-filters, e.g. excludes current members). */
  available?: MembershipItem[];
  /** Show the "add" control at all (coarse: can this row's parent be managed). */
  canAdd?: boolean;
  /** Per-item removal gate (removal is authorized per member by the backend). */
  canRemove?: (item: MembershipItem) => boolean;
  /** Freeze membership (e.g. a GitOps-managed parent). Hides add + remove. */
  isLocked?: boolean;
  /** Tooltip/title shown while locked. */
  lockReason?: string;
  /** Leave out `onAdd` and `onRemove` for a list that is only read. */
  onAdd?: (id: string) => void;
  onRemove?: (id: string) => void;
  /** a11y label for a chip's remove button. */
  removeLabel?: (item: MembershipItem) => string;
  /** a11y label for the add trigger. */
  addLabel?: string;
  /** Empty-state text for the add section (when nothing is left to add). */
  emptyAddLabel?: string;
}

const capitalize = (s: string): string =>
  s.length === 0 ? s : s[0].toUpperCase() + s.slice(1);

const byLabel = (a: MembershipItem, b: MembershipItem): number =>
  a.label.localeCompare(b.label, undefined, { sensitivity: "base" });

const NOTHING_TO_ADD: MembershipItem[] = [];

/** Above this many addable items, the add list gets a search box. */
const SEARCH_THRESHOLD = 6;

/**
 * Compact membership editor shared by every manage tab (a system's groups /
 * environments, a group's / environment's systems). Collapses to a single
 * count pill ("N systems") whose popover holds BOTH the members (removable) and
 * a searchable add list, so a row with many memberships stays ONE line tall
 * instead of wrapping a chip wall. Replaces four near-identical chip renderers
 * that used to bloat each row.
 */
export function MembershipChips({
  noun,
  assigned,
  triggerText,
  available = NOTHING_TO_ADD,
  canAdd = false,
  canRemove,
  isLocked = false,
  lockReason,
  onAdd,
  onRemove,
  removeLabel,
  addLabel,
  emptyAddLabel,
}: MembershipChipsProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  // The Radix Popover is heavy to instantiate, and a manage table mounts one of
  // these PER ROW (twice per Systems row). Defer mounting the Popover until the
  // pill is first clicked so opening a tab pays only for plain buttons.
  const [mounted, setMounted] = useState(false);
  const [query, setQuery] = useState("");
  const count = assigned.length;
  const canReallyAdd = canAdd && onAdd !== undefined && !isLocked;
  const countLabel = `${count} ${count === 1 ? noun.one : noun.many}`;

  // Both lists are shown name-sorted, but only inside the (lazily-mounted)
  // popover - so the sort is skipped entirely on the initial per-row render.
  const sortedAssigned = useMemo(
    () => (mounted ? assigned.toSorted(byLabel) : assigned),
    [assigned, mounted],
  );
  const sortedAvailable = useMemo(
    () => (mounted ? available.toSorted(byLabel) : available),
    [available, mounted],
  );
  const showSearch = sortedAvailable.length > SEARCH_THRESHOLD;
  const filteredAvailable = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sortedAvailable;
    return sortedAvailable.filter((item) =>
      item.label.toLowerCase().includes(q),
    );
  }, [sortedAvailable, query]);

  // Nothing to show and nothing to add: a plain read-only hint.
  if (count === 0 && !canReallyAdd) {
    return <span className="text-xs text-muted-foreground">No {noun.many}</span>;
  }

  // Empty-but-addable renders a dashed "+ Noun" chip; a non-empty membership
  // renders the "N noun" count chip. Both share one Chip so the lazy-mount and
  // Popover-mounted variants look identical.
  const triggerLabel =
    count === 0 ? capitalize(noun.one) : (triggerText ?? countLabel);
  const triggerChevron = count === 0 || triggerText ? undefined : <ChevronDown aria-hidden />;
  const triggerAriaLabel = count === 0 ? addLabel : `${countLabel}, show list`;

  if (!mounted) {
    return (
      <Chip
        variant={count === 0 ? "dashed" : "solid"}
        aria-label={triggerAriaLabel}
        trailingIcon={triggerChevron}
        onClick={() => {
          setMounted(true);
          setOpen(true);
        }}
      >
        {triggerLabel}
      </Chip>
    );
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <Chip
          variant={count === 0 ? "dashed" : "solid"}
          aria-label={triggerAriaLabel}
          trailingIcon={triggerChevron}
        >
          {triggerLabel}
        </Chip>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-2">
        {count > 0 && (
          <>
            <p className="mb-1.5 px-1 text-xs font-medium text-muted-foreground">
              {capitalize(noun.many)}
            </p>
            {isLocked && (
              <p className="mb-1.5 px-1 text-xs text-muted-foreground">
                {lockReason ?? GIT_MANAGED_LABEL}
              </p>
            )}
            <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
              {sortedAssigned.map((item) => {
                const removable =
                  onRemove !== undefined && !isLocked && canRemove?.(item);
                return (
                  <Chip
                    key={item.id}
                    onRemove={removable ? () => onRemove(item.id) : undefined}
                    removeLabel={removeLabel?.(item)}
                  >
                    {item.label}
                  </Chip>
                );
              })}
            </div>
          </>
        )}

        {canReallyAdd && (
          <>
            {count > 0 && <div className="my-2 border-t border-border" />}
            <p className="mb-1 px-1 text-xs font-medium text-muted-foreground">
              Add {noun.one}
            </p>
            {available.length === 0 ? (
              <p className="px-1 py-0.5 text-xs text-muted-foreground">
                {emptyAddLabel ?? `No more ${noun.many}`}
              </p>
            ) : (
              <>
                {showSearch && (
                  <SearchInput
                    className="mb-1"
                    value={query}
                    onValueChange={setQuery}
                    what={noun.many}
                    controlSize="sm"
                  />
                )}
                {filteredAvailable.length === 0 ? (
                  <p className="px-1 py-0.5 text-xs text-muted-foreground">
                    No matches.
                  </p>
                ) : (
                  <div role="listbox" aria-label={addLabel} className="max-h-48 overflow-y-auto">
                    {filteredAvailable.map((item) => (
                      <ListboxOption
                        key={item.id}
                        icon={<Plus className="h-3 w-3" aria-hidden />}
                        onSelect={() => onAdd?.(item.id)}
                      >
                        {item.label}
                      </ListboxOption>
                    ))}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
