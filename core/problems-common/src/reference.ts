/**
 * The kind of a notification reference to a problem: what a message is about,
 * for a channel that looks things up (the phone call assistant).
 */
export const PROBLEM_REFERENCE_KIND = "problems.problem";

/** The notification reference of one problem. */
export function problemReference({ problemId }: { problemId: string }): {
  kind: string;
  id: string;
} {
  return { kind: PROBLEM_REFERENCE_KIND, id: problemId };
}
