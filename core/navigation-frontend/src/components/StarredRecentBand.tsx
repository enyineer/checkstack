import React, { useEffect, useMemo, useState } from "react";
import { NavLink } from "react-router";
import { ChevronDown, Clock, GripVertical, Star } from "lucide-react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ExtensionComponent,
  NavItemDecoratorSlot,
  usePluginClient,
  useSlotExtensions,
  type SidebarTopBandContext,
} from "@checkstack/frontend-api";
import { NavigationApi, type NavItem } from "@checkstack/navigation-common";
import {
  Button,
  cn,
  focusRing,
  HoverFlyout,
  usePerformance,
  useToast,
} from "@checkstack/ui";
import { extractErrorMessage } from "@checkstack/common";
import { useRecent, useRoutes, useStarred } from "../hooks";
import { hrefForTarget } from "../nav-target.logic";
import {
  applyOrder,
  bandItems,
  moveKey,
  siblingIdsByType,
  type BandEntry,
} from "./band.logic";

/** How many recent entries the docked band shows. */
const DOCKED_RECENT = 5;

const NO_IDS: readonly string[] = [];

/** Sibling ids per resource type, shared by every decorator in the band. */
type SiblingIds = ReadonlyMap<string, readonly string[]>;

function Decorator({
  item,
  siblingIds,
}: {
  item: NavItem;
  siblingIds: SiblingIds;
}): React.ReactElement | null {
  const decorators = useSlotExtensions(NavItemDecoratorSlot);
  if (item.target.kind !== "resource") return null;
  const { resourceType, resourceId } = item.target;
  const decorator = decorators.find(
    (extension) => extension.metadata?.resourceType === resourceType,
  );
  if (!decorator) return null;
  return (
    <ExtensionComponent
      extension={decorator}
      context={{
        resourceType,
        resourceId,
        siblingIds: siblingIds.get(resourceType) ?? NO_IDS,
      }}
    />
  );
}

function ItemLink({
  item,
  href,
  onNavigate,
  compact,
  siblingIds,
}: {
  item: NavItem;
  href: string;
  onNavigate?: () => void;
  compact: boolean;
  siblingIds: SiblingIds;
}): React.ReactElement {
  return (
    <NavLink
      to={href}
      onClick={onNavigate}
      role={compact ? "menuitem" : undefined}
      className={({ isActive }) =>
        cn(
          "flex min-h-[30px] items-center gap-2 rounded px-2 text-sm",
          compact ? "" : "pl-9",
          focusRing,
          isActive
            ? "bg-selection font-bold text-foreground"
            : "text-muted-foreground hover:bg-hover hover:text-foreground",
        )
      }
    >
      {/* The status comes after the name: most kinds of item have none, and a
          slot before the name would leave those with a blank indent. */}
      <span className="min-w-0 truncate">{item.label}</span>
      <span className="inline-flex shrink-0 items-center empty:hidden">
        <Decorator item={item} siblingIds={siblingIds} />
      </span>
    </NavLink>
  );
}

/** One Starred row: the link plus a drag handle that also works by keyboard. */
function SortableStarredRow({
  entry,
  siblingIds,
  onNavigate,
  reduceMotion,
}: {
  entry: BandEntry<NavItem>;
  siblingIds: SiblingIds;
  onNavigate?: () => void;
  reduceMotion: boolean;
}): React.ReactElement {
  const { item, href } = entry;
  const sortable = useSortable({ id: item.key });
  return (
    <div
      ref={sortable.setNodeRef}
      style={{
        transform: CSS.Translate.toString(sortable.transform),
        // Reduced motion: rows jump to their place instead of sliding.
        transition: reduceMotion ? undefined : sortable.transition,
      }}
      className={cn(
        "group relative",
        sortable.isDragging && "z-10 rounded bg-surface",
      )}
    >
      <ItemLink
        item={item}
        href={href}
        onNavigate={onNavigate}
        compact={false}
        siblingIds={siblingIds}
      />
      {/* ui-kit-allow: raw-button dnd-kit drag handle: needs the sortable activator ref, listeners and an opacity reveal the kit Button does not model */}
      <button
        type="button"
        ref={sortable.setActivatorNodeRef}
        aria-label={`Reorder ${item.label}`}
        title="Drag to reorder, or press Space and use the arrow keys"
        className={cn(
          "absolute left-2 top-1/2 flex h-5 w-5 -translate-y-1/2 touch-none items-center justify-center rounded text-muted-foreground opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100",
          sortable.isDragging && "opacity-100",
          focusRing,
        )}
        {...sortable.attributes}
        {...sortable.listeners}
      >
        <GripVertical className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  );
}

/** The Starred rows with drag and keyboard reordering. */
function SortableStarredList({
  entries,
  allKeys,
  siblingIds,
  onNavigate,
}: {
  entries: BandEntry<NavItem>[];
  /** Every starred key (also rows no route opens), in saved order. */
  allKeys: string[];
  siblingIds: SiblingIds;
  onNavigate?: () => void;
}): React.ReactElement {
  const { isLowPower } = usePerformance();
  const toast = useToast();
  const client = usePluginClient(NavigationApi);
  // The order the user just chose, shown until the server list catches up.
  const [localOrder, setLocalOrder] = useState<string[] | undefined>();
  const reorder = client.reorderStarred.useMutation({
    onError: (error: unknown) => {
      setLocalOrder(undefined);
      toast.error(extractErrorMessage(error, "Could not reorder starred"));
    },
  });
  const serverOrder = entries.map((entry) => entry.item.key).join("\n");
  useEffect(() => {
    setLocalOrder(undefined);
  }, [serverOrder]);

  const shown = applyOrder({ entries, order: localOrder });
  const keys = shown.map((entry) => entry.item.key);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const next = moveKey({
      keys,
      activeKey: String(active.id),
      overKey: String(over.id),
    });
    setLocalOrder(next);
    // Keys no route opens (hidden here) keep their place after the visible ones.
    const hidden = allKeys.filter((key) => !next.includes(key));
    reorder.mutate({ keys: [...next, ...hidden] });
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={onDragEnd}
    >
      <SortableContext items={keys} strategy={verticalListSortingStrategy}>
        {shown.map((entry) => (
          <SortableStarredRow
            key={entry.item.key}
            entry={entry}
            siblingIds={siblingIds}
            onNavigate={onNavigate}
            reduceMotion={isLowPower}
          />
        ))}
      </SortableContext>
    </DndContext>
  );
}

function DockedSection({
  title,
  icon,
  entries,
  onNavigate,
  siblingIds,
  starredKeys,
}: {
  title: string;
  icon: React.ReactNode;
  entries: BandEntry<NavItem>[];
  onNavigate?: () => void;
  siblingIds: SiblingIds;
  /** Set for the Starred section: its rows are sortable. */
  starredKeys?: string[];
}): React.ReactElement | null {
  const [open, setOpen] = useState(true);
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-col gap-0.5">
      <Button
        variant="ghost"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="h-auto min-h-[30px] w-full justify-start gap-2.5 px-2 text-xs font-bold text-muted-foreground"
      >
        {icon}
        <span className="flex-1 text-left">{title}</span>
        <ChevronDown
          className={cn("h-3.5 w-3.5", !open && "-rotate-90")}
          aria-hidden
        />
      </Button>
      {open && starredKeys ? (
        <SortableStarredList
          entries={entries}
          allKeys={starredKeys}
          siblingIds={siblingIds}
          onNavigate={onNavigate}
        />
      ) : undefined}
      {open &&
        !starredKeys &&
        entries.map(({ item, href }) => (
          <ItemLink
            key={item.key}
            item={item}
            href={href}
            onNavigate={onNavigate}
            compact={false}
            siblingIds={siblingIds}
          />
        ))}
    </div>
  );
}

/**
 * Starred and Recent above the level-1 sidebar entries
 * (SidebarTopBandSlot). Docked: two collapsible lists (the 5 newest recent
 * entries). Rail: one labelled item whose flyout lists both. Renders nothing
 * while signed out or when both lists are empty.
 */
export function StarredRecentBand({
  mode,
  onNavigate,
}: SidebarTopBandContext): React.ReactElement | null {
  const routes = useRoutes();
  const starred = useStarred();
  const recent = useRecent();
  const { starredEntries, recentEntries } = bandItems({
    starred: starred.items,
    recent: recent.items,
    hrefOf: (item) => hrefForTarget({ target: item.target, routes }),
  });
  const siblingIds = useMemo(
    () => siblingIdsByType({ items: [...starred.items, ...recent.items] }),
    [starred.items, recent.items],
  );
  if (starredEntries.length === 0 && recentEntries.length === 0) return null;

  if (mode === "rail") {
    return (
      <HoverFlyout
        ariaLabel="Starred and recent"
        menuClassName="max-h-[70dvh] min-w-[220px] overflow-y-auto"
        trigger={
          <Button
            variant="ghost"
            aria-haspopup="true"
            className="h-auto min-h-[52px] w-[76px] flex-col gap-1 px-0 font-normal"
          >
            <Star className="h-4 w-4" aria-hidden />
            <span className="text-[11px] leading-[14px]">Starred</span>
          </Button>
        }
      >
        {starredEntries.length > 0 && (
          <div className="px-2 pb-1 pt-0.5 text-xs text-muted-foreground">
            Starred
          </div>
        )}
        {starredEntries.map(({ item, href }) => (
          <ItemLink
            key={item.key}
            item={item}
            href={href}
            compact
            siblingIds={siblingIds}
          />
        ))}
        {recentEntries.length > 0 && (
          <div className="px-2 pb-1 pt-1.5 text-xs text-muted-foreground">
            Recent
          </div>
        )}
        {recentEntries.slice(0, DOCKED_RECENT * 2).map(({ item, href }) => (
          <ItemLink
            key={item.key}
            item={item}
            href={href}
            compact
            siblingIds={siblingIds}
          />
        ))}
      </HoverFlyout>
    );
  }

  return (
    <div className="mb-2 flex flex-col gap-1 border-b border-border pb-2">
      <DockedSection
        title="Starred"
        icon={<Star className="h-3.5 w-3.5" aria-hidden />}
        entries={starredEntries}
        onNavigate={onNavigate}
        siblingIds={siblingIds}
        starredKeys={starred.items
          .toSorted((a, b) => a.position - b.position)
          .map((item) => item.key)}
      />
      <DockedSection
        title="Recent"
        icon={<Clock className="h-3.5 w-3.5" aria-hidden />}
        entries={recentEntries.slice(0, DOCKED_RECENT)}
        onNavigate={onNavigate}
        siblingIds={siblingIds}
      />
    </div>
  );
}
