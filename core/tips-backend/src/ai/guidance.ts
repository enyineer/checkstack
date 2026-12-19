import type { AiGuidanceSection } from "@checkstack/ai-backend-api";

/**
 * How to answer "what can I do here?" and "where do I find X?" from the welcome
 * tour instead of from memory. Contributed through `aiGuidanceExtensionPoint`,
 * so it reaches the prompt only for a principal who can use the tour tools.
 */
export const TOUR_INSTRUCTION =
  'When someone asks what they can do, where a feature lives, how to get started or "show me how X works", ' +
  "read {{tool:tour.listMyChapters}} first. It lists only the chapters this person can use, already worded for " +
  "their access (a viewer reads how to follow things, an editor how to build them), so do not promise actions " +
  "the chapters leave out. Summarise the matching chapter's steps in your own words, then give the user its " +
  "openLink as a markdown link: following it opens the tour panel at that chapter next to the page they are on, " +
  "highlighting the real buttons. Chapters marked state new have never been offered to this person; mention them " +
  "first. Only call {{tool:tour.markChapter}} when the user asks to mute, snooze or mark a chapter, and " +
  "{{tool:tour.resetTour}} only when they ask to restart the tour. If no chapter matches, say so and search the " +
  "documentation instead of inventing a path.";

export function buildTourGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "welcome-tour",
      title: "Welcome tour",
      body: TOUR_INSTRUCTION,
      tools: ["tour.listMyChapters"],
    },
  ];
}
