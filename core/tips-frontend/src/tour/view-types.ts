import type { CapabilityLevel } from "@checkstack/common";
import type { NewForYouReason } from "@checkstack/tips-common";

/** What a chapter card needs, resolved for ONE person (their level and progress). */
export interface ChapterCardData {
  id: string;
  title: string;
  /** The line for their level. */
  promise: string;
  level: CapabilityLevel;
  /**
   * The person can only read a chapter that offers more to people with more
   * access: the one case worth a badge ("You can view").
   */
  viewOnly?: boolean;
  state: "new" | "offered" | "seen" | "done";
}

/** One row of the "new for you" prompt. */
export interface PromptItemData {
  chapterId: string;
  title: string;
  promise: string;
  reason: NewForYouReason;
}

/** One step of the open chapter, resolved for ONE person. */
export interface StepViewData {
  id: string;
  title: string;
  text: string;
  /** "Open it" target exists. */
  canOpen: boolean;
  /** The step names a real element ("Show me where"). */
  hasAnchor: boolean;
  /**
   * "Show me where" looked for the element and it is neither on this page nor
   * in the navigation: the step says so instead of showing nothing.
   */
  anchorMissing?: boolean;
  /** The step's action, present only when the person may do it. */
  action?: { label: string };
  /** True / false when done detection exists, undefined otherwise. */
  done?: boolean;
}

export const REASON_LABEL: Record<NewForYouReason, string> = {
  "new-chapter": "New",
  "gained-access": "You can do more here now",
  updated: "Updated",
};
