import React from "react";
import {
  FALLBACK_LOCALE,
  readableTemplate,
  VOICE_TEMPLATE_VARIABLES,
} from "@checkstack/voice-common";
import { FormError, Label, Textarea, VariableChips } from "@checkstack/ui";
import { insertVariable, setLocalizedText } from "../builder.logic";

/**
 * One text of a call (a prompt, a confirmation) in the language being edited,
 * with chips ("problem title") that insert a variable at the caret. The value is the whole
 * locale map; only the active locale changes.
 */
export function LocalizedTextField({
  id,
  label,
  value,
  locale,
  onChange,
  required = false,
  optional = false,
  rows = 3,
  placeholder,
  error,
  hint,
  withVariables = true,
}: {
  id: string;
  label: string;
  value: Record<string, string> | undefined;
  locale: string;
  onChange: (next: Record<string, string>) => void;
  required?: boolean;
  optional?: boolean;
  rows?: number;
  placeholder?: string;
  error?: string;
  hint?: string;
  withVariables?: boolean;
}): React.ReactElement {
  const ref = React.useRef<HTMLTextAreaElement>(null);
  const text = value?.[locale] ?? "";
  const fallback =
    locale === FALLBACK_LOCALE ? undefined : value?.[FALLBACK_LOCALE];

  const insert = (name: string) => {
    const element = ref.current;
    const result = insertVariable({
      text,
      selectionStart: element?.selectionStart ?? text.length,
      selectionEnd: element?.selectionEnd ?? text.length,
      variable: name,
    });
    onChange(setLocalizedText({ text: value, locale, value: result.text }));
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(result.caret, result.caret);
    });
  };

  const errorId = `${id}-error`;
  return (
    <div className="grid gap-2">
      <Label htmlFor={id} required={required} optional={optional}>
        {label}
      </Label>
      <Textarea
        id={id}
        ref={ref}
        rows={rows}
        value={text}
        placeholder={
          placeholder ?? (fallback ? `English: ${readableTemplate({ template: fallback })}` : undefined)
        }
        onChange={(event) =>
          onChange(
            setLocalizedText({
              text: value,
              locale,
              value: event.target.value,
            }),
          )
        }
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
      />
      {withVariables && (
        <VariableChips variables={VOICE_TEMPLATE_VARIABLES} onInsert={insert} />
      )}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      <FormError id={errorId}>{error}</FormError>
    </div>
  );
}
