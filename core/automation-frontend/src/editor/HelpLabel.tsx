import React from "react";
import { FieldHelp, Label, cn } from "@checkstack/ui";
import {
  AUTOMATION_FIELD_HELP,
  type AutomationFieldHelpId,
  type FieldHelp as FieldHelpData,
} from "@checkstack/automation-common";

/**
 * Plain-text name of a help id's subject for the "i" button's accessible name.
 */
function lookup(id: AutomationFieldHelpId): FieldHelpData {
  return AUTOMATION_FIELD_HELP[id];
}

export interface HelpLabelProps {
  /** Key into the shared `AUTOMATION_FIELD_HELP` registry. */
  helpId: AutomationFieldHelpId;
  /** Visible label text. */
  children: string;
  htmlFor?: string;
  className?: string;
  /** Overrides the accessible subject (defaults to the label text). */
  subject?: string;
}

/**
 * A field label followed by its "i" help button, with the help text read from
 * the SAME registry the automation AI guidance is rendered from.
 */
export const HelpLabel: React.FC<HelpLabelProps> = ({
  helpId,
  children,
  htmlFor,
  className,
  subject,
}) => (
  <span className="inline-flex min-w-0 items-center gap-1">
    <Label htmlFor={htmlFor} className={cn("text-xs", className)}>
      {children}
    </Label>
    <FieldHelp help={lookup(helpId)} subject={subject ?? shortSubject(children)} />
  </span>
);

/** Label text up to the first colon or parenthesis, for a compact name. */
export function shortSubject(label: string): string {
  const cut = label.search(/[:(]/);
  return (cut > 0 ? label.slice(0, cut) : label).trim();
}

/** The "i" button alone, for places that already have their own label. */
export const HelpButton: React.FC<{
  helpId: AutomationFieldHelpId;
  subject: string;
}> = ({ helpId, subject }) => (
  <FieldHelp help={lookup(helpId)} subject={subject} />
);
