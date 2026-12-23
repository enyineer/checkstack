import React from "react";
import { Copy } from "lucide-react";
import { cn, focusRing } from "../../utils";
import { Button } from "../Button";
import type {
  StepVariableGroup,
  StepVariableValues,
} from "../template-completion/step-variables";
import {
  buildVariableSections,
  variableTemplateText,
} from "./step-variables-panel.logic";

export interface StepVariablesPanelProps {
  /** The steps that expose variables, in step order. */
  groups: readonly StepVariableGroup[];
  /** The last run's values; omit before the first run. */
  values?: StepVariableValues;
  /**
   * Called with the `${{ steps.<id>.<name> }}` text when the user picks
   * Copy. Defaults to writing it to the clipboard.
   */
  onCopyReference?: (text: string) => void;
  /** Heading level text. */
  title?: string;
  className?: string;
}

/**
 * The "Variables" side panel of a step editor: every variable the steps
 * extract, grouped by step, with its value from the last test run. A
 * sensitive variable is masked and can never be revealed here. Each row has a
 * Copy button that gives the `${{ steps.<id>.<name> }}` reference to paste
 * into a later step.
 */
export const StepVariablesPanel: React.FC<StepVariablesPanelProps> = ({
  groups,
  values,
  onCopyReference,
  title = "Variables",
  className,
}) => {
  const sections = buildVariableSections({ groups, values });
  const headingId = React.useId();
  const copy = (reference: string) => {
    const text = variableTemplateText({ reference });
    if (onCopyReference) onCopyReference(text);
    else void globalThis.navigator?.clipboard?.writeText(text);
  };
  return (
    <section
      aria-labelledby={headingId}
      className={cn("space-y-3 rounded-lg border border-border bg-card p-3", className)}
    >
      <h3 id={headingId} className="text-sm font-semibold">
        {title}
      </h3>
      {sections.length === 0 ? (
        <p className="text-xs italic text-muted-foreground">
          No variables yet. Steps that extract values from a response list them
          here, so later steps can use them.
        </p>
      ) : (
        sections.map((section) => (
          <div key={section.stepId} className="space-y-1">
            <h4 className="text-xs font-medium text-muted-foreground">{section.title}</h4>
            <ul className="space-y-1">
              {section.rows.map((row) => (
                <li
                  key={row.name}
                  className="flex items-start gap-2 rounded border border-border/60 bg-surface-inset px-2 py-1.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <code className="font-mono text-xs font-medium">{row.name}</code>
                      {row.type && (
                        <span className="text-[11px] text-muted-foreground">{row.type}</span>
                      )}
                      {row.sensitive && (
                        <span className="text-[11px] text-muted-foreground">sensitive</span>
                      )}
                    </div>
                    <p
                      data-variable-value={row.state}
                      className={cn(
                        "[overflow-wrap:anywhere] font-mono text-xs",
                        row.state === "value" ? "text-foreground" : "text-muted-foreground",
                        row.state === "unset" && "italic",
                      )}
                    >
                      {row.text}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className={cn("h-7 w-7 shrink-0", focusRing)}
                    aria-label={`Copy reference to ${row.name} from ${section.title}`}
                    onClick={() => copy(row.reference)}
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
};
