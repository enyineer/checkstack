import React from "react";
import { TemplateValueInput, cn } from "@checkstack/ui";
import { SecretInsert } from "./SecretInsert";
import { useFlowEditor } from "./flow-context";
import { insertAtCaret } from "./secrets.logic";

/**
 * A single-line field that completes `${{ steps.<id>.<name> }}`, `${{ env.<NAME> }}`
 * and the form's own template values, and offers "Insert secret". The completion
 * follows the step the field belongs to (only earlier steps). A secret is written
 * at the caret (replacing a selection), where the caret was when the field lost focus.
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
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  // Where the caret was when the field last lost focus (the popover takes focus).
  const selection = React.useRef<{ start: number; end: number } | undefined>(undefined);
  const watch = React.useCallback((element: HTMLInputElement | null) => {
    inputRef.current = element;
  }, []);
  const remember = () => {
    const element = inputRef.current;
    if (element?.selectionStart != null) {
      selection.current = { start: element.selectionStart, end: element.selectionEnd ?? element.selectionStart };
    }
  };
  const insert = (reference: string) => {
    const saved = selection.current;
    const { text, caret } = insertAtCaret({
      text: value,
      insert: reference,
      ...(saved
        ? {
            selectionStart: Math.min(saved.start, value.length),
            selectionEnd: Math.min(saved.end, value.length),
          }
        : {}),
    });
    onChange(text);
    selection.current = { start: caret, end: caret };
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(caret, caret);
    });
  };
  return (
    // Focus leaving the field (to the secret button) is where the caret is remembered.
    <div className={cn("flex min-w-0 items-center gap-1", className)} onBlurCapture={remember}>
      <TemplateValueInput
        id={id}
        value={value}
        onValueChange={onChange}
        completionProvider={provider}
        placeholder={placeholder}
        disabled={disabled}
        ariaLabel={label}
        className="min-w-0 flex-1"
        inputRef={watch}
      />
      <SecretInsert label={`Insert secret into ${label}`} onInsert={insert} />
    </div>
  );
};
