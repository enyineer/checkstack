import React from "react";
import { Link } from "react-router";
import { Menu, Sparkles } from "lucide-react";
import {
  ExtensionComponent,
  ExtensionSlot,
  TopBarActionsSlot,
  TopBarScopeSlot,
  TopBarSearchSlot,
  useSlotExtensions,
} from "@checkstack/frontend-api";
import { AppMark, cn, focusRing } from "@checkstack/ui";
import { FreshnessMarker } from "./FreshnessMarker";
import { TimeRangeControl } from "./TimeRangeControl";
import type { useRightPanels } from "./RightPanel";
import { sortTopBarActions } from "./top-bar.logic";

function TopBarActions(): React.ReactElement {
  const actions = sortTopBarActions({
    actions: useSlotExtensions(TopBarActionsSlot),
  });
  return (
    <>
      {actions.map((extension) => (
        <ExtensionComponent key={extension.id} extension={extension} />
      ))}
    </>
  );
}

function PanelToggles({
  panels,
  openId,
  toggle,
}: Pick<
  ReturnType<typeof useRightPanels>,
  "panels" | "openId" | "toggle"
>): React.ReactElement {
  return (
    <>
      {panels.map((panel) => {
        const id = panel.metadata?.id;
        if (id === undefined) return null;
        const open = openId === id;
        return (
          <button
            key={panel.id}
            type="button"
            aria-pressed={open}
            onClick={() => toggle(id)}
            title={
              panel.metadata?.shortcut
                ? `${panel.metadata.label} (${panel.metadata.shortcut.replace("mod", "⌘")})`
                : panel.metadata?.label
            }
            className={cn(
              "hidden h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-sm text-foreground hover:bg-muted md:inline-flex",
              open && "border-link text-link",
              focusRing,
            )}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            <span className="hidden lg:inline">{panel.metadata?.label}</span>
          </button>
        );
      })}
    </>
  );
}

/**
 * The top bar, identical on every app page: search, freshness, environment,
 * time range (only where the page uses it), the right-panel toggles
 * (Assistant), notifications and the account menu.
 */
export function TopBar({
  scope,
  showFreshness,
  onOpenMobileNav,
  rightPanels,
}: {
  scope: { environment: boolean; time: boolean };
  showFreshness: boolean;
  onOpenMobileNav: () => void;
  rightPanels: Pick<
    ReturnType<typeof useRightPanels>,
    "panels" | "openId" | "toggle"
  >;
}): React.ReactElement {
  return (
    <header className="relative z-40 flex h-14 shrink-0 items-center gap-3 border-b border-border bg-surface px-3 md:px-4">
      <button
        type="button"
        onClick={onOpenMobileNav}
        aria-label="Open navigation"
        className={cn(
          "inline-flex items-center justify-center rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground md:hidden",
          focusRing,
        )}
      >
        <Menu className="h-5 w-5" />
      </button>
      <Link to="/" className={cn("md:hidden", focusRing)} aria-label="Home">
        <AppMark size={22} title="Checkstack" />
      </Link>
      <div className="min-w-0 max-w-md flex-1">
        <ExtensionSlot slot={TopBarSearchSlot} />
      </div>
      <div className="ml-auto flex items-center gap-2">
        {showFreshness && <FreshnessMarker className="hidden lg:inline-flex" />}
        {scope.environment && <ExtensionSlot slot={TopBarScopeSlot} />}
        {scope.time && <TimeRangeControl />}
        <PanelToggles {...rightPanels} />
        <TopBarActions />
      </div>
    </header>
  );
}
