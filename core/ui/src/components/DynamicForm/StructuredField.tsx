import React from "react";
import { cn } from "../../utils";
import { SegmentedControl } from "../SegmentedControl";
import { Textarea } from "../Textarea";
import { getAjv, loadAjv } from "./ajv-loader";
import {
  formatStructured,
  parseStructured,
  problemLine,
  schemaProblems,
  type SchemaProblem,
  type StructuredFormat,
} from "./structuredField.logic";
import type { JsonSchemaProperty } from "./types";

export interface StructuredFieldIssue {
  path: ReadonlyArray<string | number>;
  message: string;
}

export interface StructuredFieldProps {
  id: string;
  /** The field's label; it names the entries of a list ("Step 2"). */
  label: string;
  value: unknown;
  /** The field's JSON Schema node; the typed text is validated against it. */
  propSchema: JsonSchemaProperty;
  /** Receives the parsed value, only while the text is valid. */
  onChange: (next: unknown) => void;
  invalid?: boolean;
  errorId?: string;
  /** Problems reported for the saved value (the server's zod issues). */
  issues?: readonly StructuredFieldIssue[];
  disabled?: boolean;
  /**
   * What is wrong with the text, or undefined once it is fine. While it is
   * wrong the value is still the one from before, so the form must not save.
   */
  onProblem?: (message?: string) => void;
  /** The problem the form already shows for this field, so it is not said twice. */
  shownError?: string;
}

const FORMATS = [
  { value: "json", label: "JSON" },
  { value: "yaml", label: "YAML" },
] as const;

/**
 * The text editor DynamicForm shows for a plugin field kind whose editor is
 * not loaded (a step list on a page that does not ship its step editor, or
 * after the editor failed): the same value, as JSON or YAML. It never
 * propagates text that does not parse or does not satisfy the field's JSON
 * Schema, and lists what is wrong with the position (line and column for
 * syntax, the step and field for schema problems). Problems the server
 * reported for the saved value show underneath too.
 */
export const StructuredField: React.FC<StructuredFieldProps> = ({
  id,
  label,
  value,
  propSchema,
  onChange,
  invalid,
  errorId,
  issues = [],
  disabled,
  onProblem,
  shownError,
}) => {
  const empty = propSchema.type === "array" ? [] : {};
  const [format, setFormat] = React.useState<StructuredFormat>("json");
  const [text, setText] = React.useState(() => formatStructured({ value, format, empty }));
  const [syntax, setSyntax] = React.useState<string | undefined>();
  const [problems, setProblems] = React.useState<SchemaProblem[]>([]);
  // The last value this editor emitted (or was given), to tell an edit made
  // here from one made elsewhere (undo, the YAML tab, a reloaded record).
  const lastValue = React.useRef<string>(JSON.stringify(value ?? null));

  const [ajv, setAjv] = React.useState(getAjv);
  React.useEffect(() => {
    if (!ajv) void loadAjv().then(() => setAjv(getAjv()));
  }, [ajv]);
  const validate = React.useMemo(() => {
    if (!ajv) return;
    try {
      return ajv.compile(propSchema);
    } catch {
      return;
    }
  }, [ajv, propSchema]);

  const problemsId = React.useId();

  // Re-seed the text when the value changes from outside.
  React.useEffect(() => {
    const serialized = JSON.stringify(value ?? null);
    if (serialized === lastValue.current) return;
    lastValue.current = serialized;
    setText(formatStructured({ value, format, empty }));
    setSyntax(undefined);
    setProblems([]);
    // `empty` and `format` are inputs of the text, not triggers of a re-seed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const edit = (next: string, nextFormat: StructuredFormat) => {
    setText(next);
    const parsed = parseStructured({ text: next, format: nextFormat });
    if (!parsed.ok) {
      setProblems([]);
      setSyntax(
        parsed.line === undefined
          ? parsed.message
          : `${parsed.message} (line ${parsed.line}, column ${parsed.column ?? 1})`,
      );
      return;
    }
    setSyntax(undefined);
    if (validate && !validate(parsed.value)) {
      setProblems(schemaProblems({ errors: validate.errors, propSchema, label }));
      return;
    }
    setProblems([]);
    lastValue.current = JSON.stringify(parsed.value ?? null);
    onChange(parsed.value);
  };

  const unsaved =
    syntax ??
    (problems[0] && problemLine({ problem: problems[0], propSchema, label }));
  const reportRef = React.useRef(onProblem);
  reportRef.current = onProblem;
  React.useEffect(() => {
    if (unsaved === undefined) return;
    reportRef.current?.(unsaved);
    return () => reportRef.current?.();
  }, [unsaved]);

  const switchFormat = (next: StructuredFormat) => {
    const parsed = parseStructured({ text, format });
    if (!parsed.ok) {
      setSyntax(`Fix the ${format.toUpperCase()} before switching to ${next.toUpperCase()}.`);
      return;
    }
    setFormat(next);
    setText(formatStructured({ value: parsed.value, format: next, empty }));
    setSyntax(undefined);
  };

  // One line per problem: the text's own first, then what the server said about
  // the saved value, unless it says the same.
  const listed = [
    ...new Set(
      [...problems, ...issues].map((problem) => problemLine({ problem, propSchema, label })),
    ),
  ].filter((line) => line !== shownError);

  return (
    <div className="space-y-2">
      <div className="flex justify-end">
        <SegmentedControl
          ariaLabel="Text format"
          size="sm"
          options={FORMATS}
          value={format}
          onValueChange={switchFormat}
        />
      </div>
      <Textarea
        id={id}
        value={text}
        disabled={disabled}
        spellCheck={false}
        onChange={(event) => edit(event.target.value, format)}
        aria-invalid={invalid || syntax !== undefined || problems.length > 0}
        aria-describedby={[errorId, listed.length > 0 ? problemsId : undefined].filter(Boolean).join(" ") || undefined}
        className={cn("min-h-40 font-mono text-xs", syntax !== undefined && "border-destructive")}
      />
      {syntax && syntax !== shownError && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {syntax}
        </p>
      )}
      {listed.length > 0 && (
        <ul id={problemsId} className="space-y-0.5 text-xs text-destructive" data-testid="structured-field-problems">
          {listed.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  );
};
