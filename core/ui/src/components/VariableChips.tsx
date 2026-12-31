import React from "react";
import { cn, focusRing, touchTargetTiny } from "../utils";

export interface VariableChip {
  /** The variable name without braces, e.g. `system.name`. */
  name: string;
  /**
   * What the chip says: "problem title". Give it for every variable a person
   * did not name themselves; without it the chip shows the token.
   */
  label?: string;
  /** What it stands for; shown as the chip's tooltip. */
  description?: string;
}

export interface VariableChipsProps {
  variables: readonly VariableChip[];
  /** Called with the variable name when a chip is pressed. */
  onInsert: (name: string) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * Chips that insert a template variable (`{{system.name}}`) into the text
 * being edited. Buttons do not take focus on press, so the caret of the
 * textarea they feed keeps its place.
 */
export function VariableChips({
  variables,
  onInsert,
  disabled = false,
  className,
}: VariableChipsProps): React.ReactElement {
  return (
    <div
      role="group"
      aria-label="Insert a value"
      className={cn("flex flex-wrap gap-1.5", className)}
    >
      {variables.map((variable) => (
        <button
          key={variable.name}
          type="button"
          disabled={disabled}
          title={variable.description}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onInsert(variable.name)}
          className={cn(
            focusRing,
            touchTargetTiny, "rounded border border-border bg-card px-2 py-0.5 text-xs text-muted-foreground",
            variable.label === undefined && "font-mono",
            "hover:bg-hover hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50",
          )}
        >
          {variable.label ?? `{{${variable.name}}}`}
        </button>
      ))}
    </div>
  );
}
