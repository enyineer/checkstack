import React from "react";
import {
  Input,
  FormError,
} from "@checkstack/ui";
import { HelpLabel } from "../editor/HelpLabel";

export interface AutomationNameFieldProps {
  value: string;
  onChange: (next: string) => void;
  /** Validation message; only rendered when `showError` is true. */
  error?: string;
  /** Whether the error may be shown (field touched or save attempted). */
  showError: boolean;
  /** Called when the user leaves the field after editing it. */
  onTouched: () => void;
  disabled?: boolean;
  autoFocus?: boolean;
}

/**
 * Name input of the automation editor. The "Name is required" error stays
 * hidden until the user edited the field and left it, or tried to save, so a
 * pristine draft shows only the example placeholder.
 */
export const AutomationNameField: React.FC<AutomationNameFieldProps> = ({
  value,
  onChange,
  error,
  showError,
  onTouched,
  disabled,
  autoFocus,
}) => {
  const editedRef = React.useRef(false);
  const visibleError = showError ? error : undefined;
  return (
    <div className="space-y-1">
      <HelpLabel helpId="automation.name" htmlFor="name" className="text-sm">
        Name
      </HelpLabel>
      <Input
        id="name"
        // Land focus in the first field when opening a fresh editor so
        // keyboard-first users can type immediately.
        autoFocus={autoFocus}
        value={value}
        onChange={(event) => {
          editedRef.current = true;
          onChange(event.target.value);
        }}
        onBlur={() => {
          // Tabbing through an untouched field is not "touching" it.
          if (editedRef.current) onTouched();
        }}
        disabled={disabled}
        placeholder="e.g. Open Jira issue when incident fires"
        aria-invalid={visibleError ? true : undefined}
        className={visibleError ? "border-destructive" : undefined}
      />
      {visibleError && (
        <FormError className="text-xs">{visibleError}</FormError>
      )}
    </div>
  );
};
