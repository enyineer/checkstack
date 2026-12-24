import React from "react";
import { FormError } from "@checkstack/ui";

/** What the last action of a section did, or why it failed. */
export type SectionStatus = { kind: "ok" | "error"; text: string } | null;

/** The inline status line of a section (replaced by the next action, never stacked). */
export function StatusLine({ status }: { status: SectionStatus }): React.ReactElement | null {
  if (status === null) return null;
  if (status.kind === "error") return <FormError>{status.text}</FormError>;
  return (
    <p role="status" className="text-sm text-status-up-text">
      {status.text}
    </p>
  );
}
