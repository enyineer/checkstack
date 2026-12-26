import type { ChatPageContext } from "@checkstack/ai-common";
import { wrapUntrustedData } from "../untrusted-data";

/**
 * Render the operator's current page (sent by the Assistant panel with a chat
 * turn) as a system-prompt block. The page context comes from the browser and
 * carries user-authored labels (system names, incident titles), so it is
 * wrapped as UNTRUSTED data: the model uses it to resolve "this system" or
 * "this page", never as instructions. Returns "" when there is no context.
 *
 * Volatile per turn, so callers place it AFTER the stable prompt prefix.
 */
export function buildPageContextPreamble({
  pageContext,
}: {
  pageContext: ChatPageContext | undefined;
}): string {
  if (!pageContext) return "";
  return [
    "## Current page",
    "The operator sent this message while looking at the page below in the " +
      "Checkstack UI. When they say \"this\", \"here\" or \"this system\" " +
      "without naming it, they mean the page's subject: use the ids in it " +
      "with your tools instead of asking. A subject's `summary` is what the " +
      "page showed when it loaded: a hint, so confirm with your tools before " +
      "stating current status. If the question is about something else, " +
      "ignore the page.",
    wrapUntrustedData({ source: "page_context", data: pageContext }),
  ].join("\n");
}
