import { clampPageContext, type ChatPageContext } from "@checkstack/ai-common";

/** The shell's page context (`usePageContext()`), as this module reads it. */
export interface ShellPageContext {
  routeId: string | undefined;
  path: string;
  params: Readonly<Record<string, string>>;
  trail: readonly string[];
  subjects: readonly {
    resourceType: string;
    id: string;
    label?: string;
    summary?: string;
  }[];
}

/**
 * The chat turn's page context from the shell's page context, or `undefined`
 * when there is nothing worth sending: no page (the full assistant view is a
 * page about the assistant itself, so it sends none) or the user turned it off.
 */
export function toChatPageContext({
  page,
  enabled,
}: {
  page: ShellPageContext;
  enabled: boolean;
}): ChatPageContext | undefined {
  if (!enabled) return undefined;
  return clampPageContext({
    path: page.path,
    routeId: page.routeId,
    trail: page.trail,
    params: page.params,
    subjects: page.subjects,
  });
}

/**
 * Short name of what the assistant is looking at, for the panel's context chip:
 * the first declared subject's label, else the deepest breadcrumb, else the path.
 */
export function pageContextLabel({
  page,
}: {
  page: ShellPageContext;
}): string {
  const subject = page.subjects.find((s) => s.label && s.label.trim());
  if (subject?.label) return subject.label;
  const crumb = page.trail.at(-1);
  if (crumb && crumb.trim()) return crumb;
  return page.path === "/" ? "Home" : page.path;
}

/** sessionStorage key holding the panel's open conversation across closes. */
export const PANEL_CONVERSATION_KEY = "checkstack.assistant.panel-conversation";

/** Href of the full assistant view, opened on `conversationId` when given. */
export function fullViewHref({
  base,
  conversationId,
}: {
  base: string;
  conversationId: string | undefined;
}): string {
  return conversationId
    ? `${base}?conversation=${encodeURIComponent(conversationId)}`
    : base;
}
