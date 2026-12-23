import React from "react";
import { getAjv, loadAjv } from "./ajv-loader";

// Deep package specifier (not "../CodeEditor"): routes through the Module
// Federation shared singleton so this never bundles its own Monaco copy.
import { CodeEditor } from "@checkstack/ui/code-editor";
import type { JsonFieldProps } from "./types";


/**
 * A JSON editor field with syntax highlighting and schema validation.
 */
export const JsonField: React.FC<JsonFieldProps> = ({
  id,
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
          validateFn.errors
            ?.map((e) => `${e.instancePath} ${e.message}`)
            .join(", "),
        );
        return false;
      }
      setError(undefined);
      return parsed;
    } catch (error_: unknown) {
      setError(`Invalid JSON: ${(error_ as Error).message}`);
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
      {error && <p className="text-xs text-destructive font-medium">{error}</p>}
    </div>
  );
};
