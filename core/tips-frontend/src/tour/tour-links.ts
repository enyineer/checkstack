import { resolveRoute, resolveText } from "@checkstack/common";
import {
  TOUR_CHAPTER_PARAM,
  TOUR_PANEL_ID,
  TOUR_PANEL_PARAM,
  type TourStepDef,
} from "@checkstack/tips-common";

/**
 * Keep the tour panel open across a navigation: the shell keeps the open panel
 * in the URL, so a link that leaves it out would close the panel on arrival.
 */
export function withTourPanel({
  href,
  chapterId,
}: {
  href: string;
  chapterId: string;
}): string {
  const [path, query = ""] = href.split("?");
  const params = new URLSearchParams(query);
  params.set(TOUR_PANEL_PARAM, TOUR_PANEL_ID);
  params.set(TOUR_CHAPTER_PARAM, chapterId);
  return `${path}?${params.toString()}`;
}

/**
 * The one page a step opens: its action when the person may do it, else its
 * page. One step has one button that leads somewhere, never two to choose from.
 */
export function stepTarget({
  step,
  actionAllowed,
}: {
  step: Pick<TourStepDef, "route" | "action">;
  actionAllowed: boolean;
}): { label: string; href: string } | undefined {
  if (step.action && actionAllowed) {
    return { label: resolveText(step.action.label), href: step.action.href };
  }
  return step.route ? { label: "Open it", href: resolveRoute(step.route) } : undefined;
}
