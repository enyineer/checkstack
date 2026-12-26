import React from "react";
import { Link } from "react-router";
import { Menu, Sparkles } from "lucide-react";
import {
  ExtensionComponent,
  ExtensionSlot,
  TopBarActionsSlot,
  TopBarScopeSlot,
  ShellRightPanelSlot,
  TopBarSearchSlot,
  useSlotExtensions,
  useText,
  type SlotExtensionEntry,
} from "@checkstack/frontend-api";
import { ShellQueries } from "@checkstack/frontend-api/host";
import {
  AppMark,
  cn,
  focusRing,
  Button,
  IconButton,
} from "@checkstack/ui";
import { FreshnessMarker } from "./FreshnessMarker";
import { TimeRangeControl } from "./TimeRangeControl";
import {
  usePanelAllowed,
  type useRightPanels,
} from "./RightPanel";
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

function PanelToggle({
  panel,
  open,
  toggle,
}: {
  panel: SlotExtensionEntry<typeof ShellRightPanelSlot>;
  open: boolean;
  toggle: (id: string) => void;
}): React.ReactElement | null {
  const allowed = usePanelAllowed({ panel });
  const t = useText();
  const id = panel.metadata?.id;
  const label =
    panel.metadata?.label === undefined ? undefined : t(panel.metadata.label);
  if (id === undefined || !allowed || panel.metadata?.hideToggle) return null;
  return (
    <Button
      variant="secondary"
      size="sm"
      aria-pressed={open}
      onClick={() => toggle(id)}
      title={
        panel.metadata?.shortcut
          ? `${label} (${panel.metadata.shortcut.replace("mod", "\u2318")})`
          : label
      }
      aria-label={label}
      className={cn(open && "border-link text-link")}
    >
      <Sparkles className="h-3.5 w-3.5" aria-hidden />
      <span className="hidden lg:inline">{label}</span>
    </Button>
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
      {panels.map((panel) => (
        <PanelToggle
          key={panel.id}
          panel={panel}
          open={openId === panel.metadata?.id}
          toggle={toggle}
        />
      ))}
    </>
  );
}

export interface TopBarProps {
  scope: { environment: boolean; time: boolean };
  showFreshness: boolean;
  onOpenMobileNav: () => void;
  rightPanels: Pick<
    ReturnType<typeof useRightPanels>,
    "panels" | "openId" | "toggle"
  >;
}

/**
 * The top bar, identical on every app page: search, freshness, environment,
 * time range (only where the page uses it), the right-panel toggles
 * (Assistant), notifications and the account menu.
 */
export function TopBar(props: TopBarProps): React.ReactElement {
  return (
    // Its counts and lists are not the page's data (see the freshness marker).
    <ShellQueries>
      <TopBarContent {...props} />
    </ShellQueries>
  );
}

function TopBarContent({
  scope,
  showFreshness,
  onOpenMobileNav,
  rightPanels,
}: TopBarProps): React.ReactElement {
  return (
    // Below lg the document scrolls and this bar PINS (`sticky`) over it, at
    // `top: inset` (the shell root pads the inset once; a fixed backdrop fills
    // the notch strip). `--shell-top-offset` (index.css) is inset + this
    // bar's height, so sticky sub-headers can pin below it. It is opaque
    // (`bg-surface`): content scrolls under it.
    <header
      data-shell-topbar=""
      className="relative z-40 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-surface px-3 max-lg:sticky max-lg:top-[env(safe-area-inset-top)] md:gap-3 md:px-4"
    >
      <IconButton
        onClick={onOpenMobileNav}
        label="Open navigation"
        className="md:hidden"
        icon={<Menu />}
      />
      {/* The home mark yields on the narrowest phones (the drawer links home):
          the bar must fit 320px with every picker present. */}
      <Link
        to="/"
        className={cn("hidden min-[360px]:block md:hidden", focusRing)}
        aria-label="Home"
      >
        <AppMark size={22} title="Checkstack" />
      </Link>
      <div className="min-w-0 max-w-md flex-1">
        <ExtensionSlot slot={TopBarSearchSlot} />
      </div>
      {/* min-w-0 + the pickers' compact phone form (no chevron, bounded label)
          keep this cluster inside the bar at 375px even with every picker
          present; the search slot beside it yields first. */}
      <div className="ml-auto flex min-w-0 items-center gap-1.5 sm:gap-2">
        {showFreshness && <FreshnessMarker className="hidden lg:inline-flex" />}
        {scope.environment && <ExtensionSlot slot={TopBarScopeSlot} />}
        {scope.time && <TimeRangeControl />}
        <PanelToggles {...rightPanels} />
        <TopBarActions />
      </div>
    </header>
  );
}
