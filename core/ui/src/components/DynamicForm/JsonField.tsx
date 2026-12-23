import React from "react";
import { getAjv, loadAjv } from "./ajv-loader";

// Deep package specifier (not "../CodeEditor"): routes through the Module
// Federation shared singleton so this never bundles its own Monaco copy.
import { CodeEditor } from "@checkstack/ui/code-editor";
import { problemLine, schemaProblems } from "./structuredField.logic";
import type { JsonFieldProps } from "./types";
import { extractErrorMessage } from "@checkstack/common";


/**
 * A JSON editor field with syntax highlighting and schema validation.
 */
export const JsonField: React.FC<JsonFieldProps> = ({
  id,
  label,
  value,
  propSchema,
  onChange,
}) => {
  const [internalValue, setInternalValue] = React.useState(
    JSON.stringify(value || {}, undefined, 2),
  );
  const [error, setError] = React.useState<string | undefined>();
  const lastPropValue = React.useRef(value);

  // Ajv is loaded on demand (it is ~185 KB no first route needs).
  const [ajv, setAjv] = React.useState(getAjv);
  React.useEffect(() => {
    if (!ajv) void loadAjv().then(setAjv);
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
      setInternalValue(JSON.stringify(value || {}, undefined, 2));
      lastPropValue.current = value;
      setError(undefined);
    }
  }, [value]);

  const validate = (val: string) => {
    try {
      const parsed = JSON.parse(val);
      if (!validateFn) {
        setError(undefined);
        return parsed;
      }

      const valid = validateFn(parsed);
      if (!valid) {
        setError(
          [
            ...new Set(
              schemaProblems({ errors: validateFn.errors, propSchema, label }).map((problem) =>
                problemLine({ problem, propSchema, label }),
              ),
            ),
          ].join(" "),
        );
        return false;
      }
      setError(undefined);
      return parsed;
    } catch (error_: unknown) {
      setError(`This is not valid JSON: ${extractErrorMessage(error_)}`);
      return false;
    }
  };

  const handleChange = (code: string) => {
    setInternalValue(code);
    const parsed = validate(code);
    if (parsed !== false) {
      lastPropValue.current = parsed;
      onChange(parsed);
    }
  };

  return (
    <div className="space-y-2">
      <CodeEditor
        id={id}
        value={internalValue}
        onChange={handleChange}
        language="json"
        minHeight="100px"
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
};
