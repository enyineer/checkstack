import * as React from "react";
import { UNSAFE_LocationContext } from "react-router";
import { createRegisteredContext } from "../utils/registered-context";
import {
  shouldCloseOnLinkClick,
  shouldCloseOnLocationChange,
} from "./closeOnNavigate.logic";

export interface CloseOnNavigateProps {
  /**
   * The overlay closes itself (through `onOpenChange`) when the app goes to
   * another page while it is open, and when a link in it leads to the page
   * already shown. Default `true`. Set `false` only for an overlay whose open
   * state IS part of the address (`/runs/:runId` opens the run's sheet).
   */
  closeOnNavigate?: boolean;
}

interface OverlayNavigationValue {
  /** A link to the page already shown was clicked inside the overlay. */
  closeForLink: () => void;
  /** Whether the overlay is closing because of a navigation. */
  closingForNavigation: () => boolean;
  pathname: string | undefined;
}

/** `null` outside an overlay, and in one that opted out. */
const OverlayNavigationContext = createRegisteredContext<OverlayNavigationValue | null>(
  "ui.OverlayNavigationContext",
  null,
);

/**
 * The open state of an overlay root, with the close-on-navigate rule. The root
 * is always controlled, so a caller that controls `open` hears the close through
 * `onOpenChange` like any other. Outside a router it only holds the state.
 */
export function useClosingOverlayRoot({
  open,
  defaultOpen = false,
  onOpenChange,
  closeOnNavigate = true,
}: CloseOnNavigateProps & {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}): {
  open: boolean;
  setOpen: (open: boolean) => void;
  navigation: OverlayNavigationValue | null;
} {
  const [ownOpen, setOwnOpen] = React.useState(defaultOpen);
  const isOpen = open ?? ownOpen;
  // A context read, not `useLocation`, which throws outside a router.
  const pathname = React.useContext(UNSAFE_LocationContext)?.location?.pathname;

  const setOpen = (next: boolean): void => {
    if (open === undefined) setOwnOpen(next);
    onOpenChange?.(next);
  };

  const latest = React.useRef({ isOpen, setOpen });
  latest.current = { isOpen, setOpen };
  const byNavigation = React.useRef(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  React.useEffect(() => () => clearTimeout(timer.current), []);

  const previous = React.useRef({ pathname, open: isOpen });
  React.useEffect(() => {
    const next = { pathname, open: isOpen };
    const before = previous.current;
    previous.current = next;
    // Opened again: the next close is an ordinary one.
    if (isOpen && !before.open) byNavigation.current = false;
    if (!closeOnNavigate) return;
    if (!shouldCloseOnLocationChange({ previous: before, next })) return;
    // After this navigation's other effects, so a shell that rewrites the query
    // on arrival (the right panel) is closed last, with its current handler. A
    // page-owned overlay has unmounted by then and nothing is called.
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (!latest.current.isOpen) return;
      byNavigation.current = true;
      latest.current.setOpen(false);
    });
  }, [pathname, isOpen, closeOnNavigate]);

  return {
    open: isOpen,
    setOpen,
    navigation: closeOnNavigate
      ? {
          pathname,
          closingForNavigation: () => byNavigation.current,
          closeForLink: () => {
            byNavigation.current = true;
            latest.current.setOpen(false);
          },
        }
      : null,
  };
}

export const OverlayNavigationProvider = OverlayNavigationContext.Provider;

/**
 * What an overlay's content element needs: close on a link to the current page,
 * and keep focus off the trigger when a navigation closed it (focusing it would
 * scroll the new page back to it).
 */
export function useOverlayContentNavigation({
  onClickCapture,
  onCloseAutoFocus,
}: {
  onClickCapture?: React.MouseEventHandler<HTMLDivElement>;
  onCloseAutoFocus?: (event: Event) => void;
}): {
  onClickCapture: React.MouseEventHandler<HTMLDivElement>;
  onCloseAutoFocus: (event: Event) => void;
} {
  const navigation = React.useContext(OverlayNavigationContext);
  return {
    // Capture: a link that stops propagation is still seen.
    onClickCapture: (event) => {
      onClickCapture?.(event);
      if (!navigation || !(event.target instanceof Element)) return;
      const anchor = event.target.closest("a[href]");
      if (!anchor) return;
      const closes = shouldCloseOnLinkClick({
        pathname: navigation.pathname,
        click: {
          button: event.button,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
          shiftKey: event.shiftKey,
          altKey: event.altKey,
          href: anchor.getAttribute("href") ?? "",
          target: anchor.getAttribute("target") ?? "",
          download: anchor.hasAttribute("download"),
          keepsOverlay: anchor.closest("[data-keeps-overlay]") !== null,
        },
      });
      if (closes) navigation.closeForLink();
    },
    onCloseAutoFocus: (event) => {
      onCloseAutoFocus?.(event);
      if (navigation?.closingForNavigation()) event.preventDefault();
    },
  };
}
