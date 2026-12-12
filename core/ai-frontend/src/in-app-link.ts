/**
 * The in-app target of a click inside an assistant message, when it is a
 * query-only link such as `?panel=tour&chapter=incident.respond` (the welcome
 * tour's `openLink`). Following it should open the panel beside the current
 * page, not reload the page, so the conversation navigates with the router.
 * Anything else (external links, hash links, no link) is left to the browser.
 */
export function inAppQueryLink({
  target,
}: {
  target: EventTarget | null;
}): string | undefined {
  if (!(target instanceof Element)) return undefined;
  const href = target.closest("a")?.getAttribute("href");
  return href?.startsWith("?") ? href : undefined;
}
