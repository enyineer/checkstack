import React from "react";
import { loadAjv } from "./ajv-loader";

// Deep package specifier (not "../CodeEditor"): routes through the Module
// Federation shared singleton so this never bundles its own Monaco copy.
import { CodeEditor } from "@checkstack/ui/code-editor";
import { jsonRecordProblem, NOT_JSON } from "./jsonRecord.logic";
import type { JsonFieldProps } from "./types";

/** The text of a value; a text that did not parse is held as it was typed. */
const textOf = (value: JsonFieldProps["value"]): string =>
  typeof value === "string" ? value : JSON.stringify(value || {}, undefined, 2);

/**
 * A JSON editor field with syntax highlighting and schema validation.
 */
export const JsonField: React.FC<JsonFieldProps> = ({
  id,
  label,
  value,
  propSchema,
  shownError,
  storedSecretPaths,
  onChange,
  onInvalid,
}) => {
  const [internalValue, setInternalValue] = React.useState(textOf(value));
  const [error, setError] = React.useState(
    typeof value === "string" ? NOT_JSON : undefined,
  );
  const lastPropValue = React.useRef(value);

  // Ajv is loaded on demand (it is ~185 KB no first route needs).
  React.useEffect(() => {
    void loadAjv();
  }, []);

  // Sync internal value ONLY when external value changes from outside
  React.useEffect(() => {
    const valueString = JSON.stringify(value);
    const lastValueString = JSON.stringify(lastPropValue.current);

    if (valueString !== lastValueString) {
      setInternalValue(textOf(value));
      lastPropValue.current = value;
      setError(typeof value === "string" ? NOT_JSON : undefined);
    }
  }, [value]);

  const handleChange = (code: string) => {
    setInternalValue(code);
    let parsed: unknown;
    let problem: string | undefined;
    try {
      parsed = JSON.parse(code);
      // A JSON string is no record either; held as a value it would read as text.
      if (typeof parsed === "string") parsed = code;
      problem = jsonRecordProblem({
        propSchema,
        label,
        value: parsed,
        ...(storedSecretPaths ? { storedSecretPaths } : {}),
      });
    } catch {
      parsed = code;
      problem = NOT_JSON;
    }
    setError(problem);
    if (problem !== undefined && !onInvalid) return;
    lastPropValue.current = parsed as JsonFieldProps["value"];
    if (problem === undefined) onChange(parsed as Record<string, unknown>);
    else onInvalid?.(parsed);
  };

  return (
    <div className="space-y-2">
      <CodeEditor
        id={id}
        value={internalValue}
        onValueChange={handleChange}
        language="json"
        minHeight="100px"
      />
      {error && error !== shownError && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
};
