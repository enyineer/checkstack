import React from "react";
import { TemplateValueInput, cn } from "@checkstack/ui";
import { SecretInsert } from "./SecretInsert";
import { useFlowEditor } from "./flow-context";
import { insertAtCaret } from "./secrets.logic";

/**
 * A single-line field that completes `${{ steps.<id>.<name> }}` and
 * `${{ env.<NAME> }}` and offers "Insert secret". The completion follows the
 * step the field belongs to (only earlier steps).
 */
export const TemplateField: React.FC<{
  id: string;
  /** Index of the step the field belongs to. */
  stepIndex: number;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  label: string;
  className?: string;
}> = ({ id, stepIndex, value, onChange, placeholder, label, className }) => {
  const { completionFor, disabled } = useFlowEditor();
  const provider = React.useMemo(
    () => completionFor({ index: stepIndex }),
    [completionFor, stepIndex],
  );
  return (
    <div className={cn("flex min-w-0 items-center gap-1", className)}>
      <TemplateValueInput
        id={id}
        value={value}
        onChange={onChange}
        completionProvider={provider}
        placeholder={placeholder}
        disabled={disabled}
        aria-label={label}
        className="min-w-0 flex-1"
      />
      <SecretInsert
        label={`Insert secret into ${label}`}
        onInsert={(reference) => onChange(insertAtCaret({ text: value, insert: reference }).text)}
      />
    </div>
  );
};
