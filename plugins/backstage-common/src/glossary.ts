/**
 * The one glossary word for rejecting a component-to-system link (plan v2,
 * decision 15). The review's claim action, the procedures' docs, the AI tools
 * and the docs all say "reject"; the pinned label is "Reject link". Never say
 * "ignore" for this action in anything a person reads, so one concept has one
 * word. A repo guard (`scripts/backstage-glossary.test.ts`) fails on the old
 * word.
 */

/** The review's claim action label: rejecting a link. */
export const BACKSTAGE_REJECT_LINK_LABEL = "Reject link";

/** The review's tab label for links that were rejected. */
export const BACKSTAGE_REJECTED_TAB_LABEL = "Rejected";
