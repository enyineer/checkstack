import { resolveRoute } from "@checkstack/common";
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
 * Whether "Open it" adds anything: it does not when the step's action goes to
 * the very page the step's route points at (two buttons, one destination).
 */
export function hasDistinctOpenTarget({
  step,
}: {
  step: Pick<TourStepDef, "route" | "action">;
}): boolean {
  if (!step.route) return false;
  return !(step.action && step.action.href === resolveRoute(step.route));
}
