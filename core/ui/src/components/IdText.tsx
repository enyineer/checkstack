import React from "react";
import { cn } from "../utils";

export interface IdTextProps {
  /** The raw identifier to show (a request id, trace id, client id, ...). */
  value: string;
  /**
   * What the value is. `"quote"` (default) is an identifier the user reads or
   * quotes (request id, client id, token). `"key"` is a human-readable key
   * (a slug such as `healthcheck`) that is never a UUID: the E2E id-leak guard
   * still flags a UUID inside it, and the lint rule allows it beside a name.
   */
  kind?: "quote" | "key";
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
 * carries `data-id-display`, which the E2E id-leak guard exempts (except a
 * UUID inside a `kind="key"` value). Never put a record's id under its name as
 * a row subtitle: the lint rule flags that.
 */
export const IdText: React.FC<IdTextProps> = ({ value, kind = "quote", className }) => (
  <code
    data-id-display={kind}
    className={cn("font-mono text-xs [overflow-wrap:anywhere]", className)}
  >
    {value}
  </code>
);
IdText.displayName = "IdText";
