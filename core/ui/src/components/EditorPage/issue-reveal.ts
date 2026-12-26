import * as React from "react";
import { createRegisteredContext } from "../../utils/registered-context";

/**
 * Whether the page's problems are shown yet. The save bar turns it on at the
 * first save attempt; the sections, the index and every generated form on the
 * page read it, so nothing is red before and nothing stays silent after.
 */
export const IssueRevealContext = createRegisteredContext<
  { revealed: boolean; setRevealed: (revealed: boolean) => void } | undefined
>("ui.IssueRevealContext");

/** Whether a save was attempted on the editor page around this component; `undefined` outside one. */
export function useIssuesRevealed(): boolean | undefined {
  return React.useContext(IssueRevealContext)?.revealed;
}
