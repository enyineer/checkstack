/**
 * When an overlay (Sheet, Dialog, Popover and everything built on them) closes
 * because the app moved on. See `closeOnNavigate.tsx`.
 */

/**
 * The page changed under an overlay that was already open. Another pathname
 * counts; a change of only the query or the hash does not (filters and tabs
 * inside an overlay live there). An overlay whose open state arrives in the same
 * render as the new pathname was opened BY that navigation and stays.
 */
export function shouldCloseOnLocationChange({
  previous,
  next,
}: {
  previous: { pathname: string | undefined; open: boolean };
  next: { pathname: string | undefined; open: boolean };
}): boolean {
  return (
    previous.pathname !== undefined &&
    next.pathname !== undefined &&
    previous.pathname !== next.pathname &&
    previous.open &&
    next.open
  );
}

export interface OverlayLinkClick {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  /** The anchor's `href` ATTRIBUTE, as written. */
  href: string;
  target: string;
  download: boolean;
  /** The anchor, or an element around it, has `data-keeps-overlay`. */
  keepsOverlay: boolean;
}

/** A pathname as a URL writes it, so an encoded and a plain one compare equal. */
function normalizedPathname(path: string): string {
  return new URL(path, "http://overlay.invalid").pathname;
}

/**
 * A plain click on an in-app link to the page that is already shown (the same
 * pathname): no pathname change will follow, yet the reader asked to see that
 * page. A link to ANOTHER pathname is left to
 * {@link shouldCloseOnLocationChange}, so a navigation that an unsaved-changes
 * guard holds closes nothing.
 */
export function shouldCloseOnLinkClick({
  click,
  pathname,
}: {
  click: OverlayLinkClick;
  pathname: string | undefined;
}): boolean {
  if (pathname === undefined) return false;
  if (click.button !== 0) return false;
  // A modified click opens a new tab or window, or downloads.
  if (click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return false;
  if (click.target !== "" && click.target !== "_self") return false;
  if (click.download || click.keepsOverlay) return false;
  // Only in-app links: root-relative. An external address leaves the app (or
  // opens beside it), and `#section` jumps inside the overlay.
  if (!click.href.startsWith("/") || click.href.startsWith("//")) return false;
  return normalizedPathname(click.href) === normalizedPathname(pathname);
}
