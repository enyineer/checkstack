import { defineTourContribution } from "@checkstack/tips-common";
import { aiRoutes } from "./routes";

/**
 * The assistant's part of the welcome tour. The assistant itself opens from
 * the top bar and explains itself, so its two Automations pages (saved
 * memories and skills) are plain lists a chapter would add nothing to.
 */
export const aiTourContribution = defineTourContribution({
  exempt: [
    {
      route: aiRoutes.routes.memories,
      reason:
        "Part of the assistant, which opens from the top bar and explains itself; the page is a plain list of saved memories.",
    },
    {
      route: aiRoutes.routes.skills,
      reason:
        "Part of the assistant, which opens from the top bar and explains itself; the page is a plain list of saved skills.",
    },
  ],
});
