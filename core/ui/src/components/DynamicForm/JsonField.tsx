import React from "react";
import { getAjv, loadAjv } from "./ajv-loader";

// Deep package specifier (not "../CodeEditor"): routes through the Module
// Federation shared singleton so this never bundles its own Monaco copy.
import { CodeEditor } from "@checkstack/ui/code-editor";
import { problemLine, schemaProblems } from "./structuredField.logic";
import { NOT_JSON } from "./validation.logic";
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
  onChange,
  onInvalid,
}) => {
  const [internalValue, setInternalValue] = React.useState(textOf(value));
  const [error, setError] = React.useState(
    typeof value === "string" ? NOT_JSON : undefined,
  );
  const lastPropValue = React.useRef(value);

  // Ajv is loaded on demand (it is ~185 KB no first route needs).
  const [ajv, setAjv] = React.useState(getAjv);
  React.useEffect(() => {
    if (!ajv) void loadAjv().then(() => setAjv(getAjv()));
  }, [ajv]);

  const validateFn = React.useMemo(() => {
    if (!ajv) return;
    try {
      return ajv.compile(propSchema);
    } catch {
      return;
    }
  }, [ajv, propSchema]);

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

  const problemOf = (parsed: unknown): string | undefined => {
    if (!validateFn || validateFn(parsed)) return undefined;
    return [
      ...new Set(
        schemaProblems({ errors: validateFn.errors, propSchema, label }).map((problem) =>
          problemLine({ problem, propSchema, label }),
        ),
      ),
    ].join(" ");
  };

  const handleChange = (code: string) => {
    setInternalValue(code);
    let parsed: unknown;
    let problem: string | undefined;
    try {
      parsed = JSON.parse(code);
      problem = problemOf(parsed);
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
