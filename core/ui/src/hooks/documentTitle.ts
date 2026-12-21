import { useEffect } from "react";

/**
 * The browser tab title, composed in ONE place so a page name and the live
 * status prefix never overwrite each other:
 *
 *   `[status prefix][page title · ]Checkstack`
 *
 * - {@link usePageTitle} (called by `PageLayout`) sets the page part;
 * - `useDocumentStatusIcon` sets the status prefix ("Systems down · ").
 *
 * With no page title registered the app name alone is shown, or - for a page
 * that manages `document.title` itself (the public status page) - the title it
 * set is left alone.
 */
export const APP_TITLE = "Checkstack";

const SEPARATOR = " · ";

/** The tab title for a page and an optional status prefix. */
export function composeDocumentTitle({
  pageTitle,
  statusPrefix,
}: {
  pageTitle: string | undefined;
  statusPrefix: string | undefined;
}): string {
  const trimmed = pageTitle?.trim();
  const base = trimmed ? `${trimmed}${SEPARATOR}${APP_TITLE}` : APP_TITLE;
  return `${statusPrefix ?? ""}${base}`;
}

interface TitleEntry {
  id: number;
  title: string;
}

const entries: TitleEntry[] = [];
let nextId = 1;
let statusPrefix: string | undefined;
let appliedPrefix: string | undefined;
/** The last write came from a registered page title (not an external one). */
let ownsTitle = false;

function stripPrefix({
  title,
  prefix,
}: {
  title: string;
  prefix: string | undefined;
}): string {
  return prefix && title.startsWith(prefix) ? title.slice(prefix.length) : title;
}

function apply(): void {
  if (typeof document === "undefined") return;
  const page = entries.at(-1)?.title;
  if (page === undefined) {
    const base = ownsTitle
      ? APP_TITLE
      : stripPrefix({ title: document.title, prefix: appliedPrefix });
    document.title = `${statusPrefix ?? ""}${base}`;
    ownsTitle = false;
  } else {
    document.title = composeDocumentTitle({ pageTitle: page, statusPrefix });
    ownsTitle = true;
  }
  appliedPrefix = statusPrefix;
}

/** Set (or clear) the status prefix of the tab title ("Systems down · "). */
export function setDocumentStatusPrefix({
  prefix,
}: {
  prefix: string | undefined;
}): void {
  statusPrefix = prefix;
  apply();
}

/**
 * Name the browser tab after the current page ("Secrets · Checkstack"). The
 * most recently mounted page wins; the title is released on unmount. Pages
 * built on `PageLayout` get this for free.
 */
export function usePageTitle(title: string | undefined): void {
  useEffect(() => {
    if (typeof document === "undefined" || !title?.trim()) return;
    const entry: TitleEntry = { id: nextId++, title };
    entries.push(entry);
    apply();
    return () => {
      const index = entries.findIndex((candidate) => candidate.id === entry.id);
      if (index !== -1) entries.splice(index, 1);
      apply();
    };
  }, [title]);
}
