import React, { useState } from "react";
import { NavLink } from "react-router";
import { ChevronDown, Clock, Star } from "lucide-react";
import {
  ExtensionComponent,
  NavItemDecoratorSlot,
  useSlotExtensions,
  type SidebarTopBandContext,
} from "@checkstack/frontend-api";
import type { NavItem } from "@checkstack/navigation-common";
import { cn, focusRing } from "@checkstack/ui";
import { useRecent, useRoutes, useStarred } from "../hooks";
import { hrefForTarget } from "../nav-target.logic";
import { bandItems } from "./band.logic";

/** How many recent entries the docked band shows. */
const DOCKED_RECENT = 5;

function Decorator({ item }: { item: NavItem }): React.ReactElement | null {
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
      context={{ resourceType, resourceId }}
    />
  );
}

function ItemLink({
  item,
  href,
  onNavigate,
  compact,
}: {
  item: NavItem;
  href: string;
  onNavigate?: () => void;
  compact: boolean;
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
      <Decorator item={item} />
      <span className="truncate">{item.label}</span>
    </NavLink>
  );
}

function DockedSection({
  title,
  icon,
  entries,
  onNavigate,
}: {
  title: string;
  icon: React.ReactNode;
  entries: { item: NavItem; href: string }[];
  onNavigate?: () => void;
}): React.ReactElement | null {
  const [open, setOpen] = useState(true);
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-col gap-0.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          "flex min-h-[30px] items-center gap-2.5 rounded px-2 text-xs font-bold text-muted-foreground hover:bg-hover",
          focusRing,
        )}
      >
        {icon}
        <span className="flex-1 text-left">{title}</span>
        <ChevronDown
          className={cn("h-3.5 w-3.5", !open && "-rotate-90")}
          aria-hidden
        />
      </button>
      {open &&
        entries.map(({ item, href }) => (
          <ItemLink
            key={item.key}
            item={item}
            href={href}
            onNavigate={onNavigate}
            compact={false}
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
  if (starredEntries.length === 0 && recentEntries.length === 0) return null;

  if (mode === "rail") {
    return (
      <div className="group relative">
        <button
          type="button"
          aria-haspopup="true"
          className={cn(
            "flex w-[76px] min-h-[52px] flex-col items-center justify-center gap-1 rounded text-foreground hover:bg-hover",
            focusRing,
          )}
        >
          <Star className="h-4 w-4" aria-hidden />
          <span className="text-[11px] leading-[14px]">Starred</span>
        </button>
        <div
          role="menu"
          aria-label="Starred and recent"
          className="absolute left-full top-0 z-50 ml-1 hidden max-h-[70vh] min-w-[220px] flex-col gap-0.5 overflow-y-auto rounded-lg border border-border bg-surface p-1.5 shadow-float group-focus-within:flex group-hover:flex"
        >
          {starredEntries.length > 0 && (
            <div className="px-2 pb-1 pt-0.5 text-xs text-muted-foreground">
              Starred
            </div>
          )}
          {starredEntries.map(({ item, href }) => (
            <ItemLink key={item.key} item={item} href={href} compact />
          ))}
          {recentEntries.length > 0 && (
            <div className="px-2 pb-1 pt-1.5 text-xs text-muted-foreground">
              Recent
            </div>
          )}
          {recentEntries.slice(0, DOCKED_RECENT * 2).map(({ item, href }) => (
            <ItemLink key={item.key} item={item} href={href} compact />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mb-2 flex flex-col gap-1 border-b border-border pb-2">
      <DockedSection
        title="Starred"
        icon={<Star className="h-3.5 w-3.5" aria-hidden />}
        entries={starredEntries}
        onNavigate={onNavigate}
      />
      <DockedSection
        title="Recent"
        icon={<Clock className="h-3.5 w-3.5" aria-hidden />}
        entries={recentEntries.slice(0, DOCKED_RECENT)}
        onNavigate={onNavigate}
      />
    </div>
  );
}
