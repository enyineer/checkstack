import React from "react";
import { cn } from "../utils";

export interface IdTextProps {
  /** The raw identifier to show (a request id, trace id, client id, ...). */
  value: string;
  /** Optional className for the code element. */
  className?: string;
}

/**
 * The sanctioned way to show a raw identifier to the user.
 *
 * A record's id is never the label of that record: show its name (or an
 * "Unknown <thing>" placeholder). Some identifiers ARE the content, though -
 * a request or trace id to quote in a bug report, an OAuth client id, a plugin
 * id in developer tooling. Render those through `IdText` (or `CopyableValue`
 * when the user will copy it): the value goes in a prop, which the
 * `checkstack/no-raw-id-display` lint rule does not read, and the element
 * carries `data-id-display`, which the E2E id-leak guard exempts.
 */
export const IdText: React.FC<IdTextProps> = ({ value, className }) => (
  <code
    data-id-display=""
    className={cn("font-mono text-xs [overflow-wrap:anywhere]", className)}
  >
    {value}
  </code>
);
IdText.displayName = "IdText";
