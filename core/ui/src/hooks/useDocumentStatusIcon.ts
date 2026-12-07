import { useEffect } from "react";
import type { StatusKind } from "@checkstack/common";
import { appMarkDataUri } from "../components/AppMark.logic";

/**
 * Point the page's `<link rel="icon">` at `href`, creating the link if the
 * document has none. Returns the previous href ("" when there was none) so
 * the caller can restore it.
 */
export function setDocumentIcon({
  doc,
  href,
}: {
  doc: Document;
  href: string;
}): string {
  let link = doc.querySelector<HTMLLinkElement>('link[rel~="icon"]');
  if (!link) {
    link = doc.createElement("link");
    link.rel = "icon";
    doc.head.append(link);
  }
  const previous = link.getAttribute("href") ?? "";
  link.setAttribute("type", "image/svg+xml");
  link.setAttribute("href", href);
  return previous;
}

/** Strip a prefix this hook added, so repeated updates never stack prefixes. */
export function withTitlePrefix({
  title,
  prefix,
  previousPrefix,
}: {
  title: string;
  prefix: string | undefined;
  previousPrefix: string | undefined;
}): string {
  const base =
    previousPrefix && title.startsWith(previousPrefix)
      ? title.slice(previousPrefix.length)
      : title;
  return prefix ? `${prefix}${base}` : base;
}

/**
 * Show the worst status in the browser tab: swaps the favicon to the app mark
 * carrying the status glyph (degraded / down / maintenance; up, no data and
 * paused show the plain mark) and optionally prefixes `document.title`
 * (e.g. "(1 down) "). Restores the original icon and title on unmount.
 */
export function useDocumentStatusIcon({
  status,
  titlePrefix,
}: {
  status: StatusKind | undefined;
  titlePrefix?: string;
}): void {
  useEffect(() => {
    if (typeof document === "undefined") return;
    const previousHref = setDocumentIcon({
      doc: document,
      href: appMarkDataUri({ status }),
    });
    return () => {
      if (previousHref) setDocumentIcon({ doc: document, href: previousHref });
    };
  }, [status]);

  useEffect(() => {
    if (typeof document === "undefined" || !titlePrefix) return;
    document.title = withTitlePrefix({
      title: document.title,
      prefix: titlePrefix,
      previousPrefix: undefined,
    });
    return () => {
      document.title = withTitlePrefix({
        title: document.title,
        prefix: undefined,
        previousPrefix: titlePrefix,
      });
    };
  }, [titlePrefix]);
}
