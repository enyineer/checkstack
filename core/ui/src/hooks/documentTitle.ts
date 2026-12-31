import { sharedState } from "@checkstack/common";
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

/**
 * Who titles the tab: one stack for the host and every plugin page, so a
 * plugin's title does not fight the host's status prefix.
 */
const tab = sharedState({
  key: "ui.documentTitle",
  create: (): {
    entries: TitleEntry[];
    nextId: number;
    statusPrefix: string | undefined;
    appliedPrefix: string | undefined;
    /** The last write came from a registered page title (not an external one). */
    ownsTitle: boolean;
  } => ({
    entries: [],
    nextId: 1,
    statusPrefix: undefined,
    appliedPrefix: undefined,
    ownsTitle: false,
  }),
});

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
  const page = tab.entries.at(-1)?.title;
  if (page === undefined) {
    const base = tab.ownsTitle
      ? APP_TITLE
      : stripPrefix({ title: document.title, prefix: tab.appliedPrefix });
    document.title = `${tab.statusPrefix ?? ""}${base}`;
    tab.ownsTitle = false;
  } else {
    document.title = composeDocumentTitle({ pageTitle: page, statusPrefix: tab.statusPrefix });
    tab.ownsTitle = true;
  }
  tab.appliedPrefix = tab.statusPrefix;
}

/** Set (or clear) the status prefix of the tab title ("Systems down · "). */
export function setDocumentStatusPrefix({
  prefix,
}: {
  prefix: string | undefined;
}): void {
  tab.statusPrefix = prefix;
  apply();
}

/**
 * Name the browser tab after the current page ("Secrets · Checkstack"). The
 * most recently mounted page wins; the title is released on unmount. Pages
 * built on `PageLayout` get this for free.
 *
 * @public Names the browser tab for a page that does not use `PageLayout`.
 */
export function usePageTitle(title: string | undefined): void {
  useEffect(() => {
    if (typeof document === "undefined" || !title?.trim()) return;
    const entry: TitleEntry = { id: tab.nextId++, title };
    tab.entries.push(entry);
    apply();
    return () => {
      const index = tab.entries.findIndex((candidate) => candidate.id === entry.id);
      if (index !== -1) tab.entries.splice(index, 1);
      apply();
    };
  }, [title]);
}
