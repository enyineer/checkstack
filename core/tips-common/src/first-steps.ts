import { pluginMetadata } from "./plugin-metadata";
import { defineContributedTourChapter, defineTourContribution } from "./tour";

/**
 * The platform's "First steps" chapter. It belongs to no feature plugin: the
 * plugins that own the first things to do (add a system, attach a health check,
 * connect a notification channel) contribute their own step to it with
 * `defineTourStepContribution`. It shows when at least one step is usable for
 * the person, and a plugin that is not installed simply adds no step.
 */
export const firstStepsChapter = defineContributedTourChapter({
  plugin: pluginMetadata,
  key: "first-steps",
  title: "First steps",
  promise: "The first things to do in Checkstack, picked for your access.",
  levelPromise: "A few steps to bring Checkstack to life.",
  order: 5,
  since: "1.0.0",
});

/** `tips.first-steps` (stored in progress and used in links). */
export const FIRST_STEPS_CHAPTER_ID = firstStepsChapter.id;

/** What the tips plugin itself contributes to the tour. */
export const tipsTourContribution = defineTourContribution({
  chapters: [firstStepsChapter],
});
