import { useRef } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { useStreamSettingsPart } from "@checkstack/telemetry-frontend";
import {
  Input,
  Label,
  Button,
  DeleteIconButton,
  Panel,
  useEditorForm,
  SettingsSection,
} from "@checkstack/ui";
import {
  LogstreamApi,
  MAX_TRACE_EXTRACTION_PATHS,
  type LogStream,
} from "@checkstack/logstream-common";
import { Plus } from "lucide-react";
import {
  formToTraceExtraction,
  traceExtractionToForm,
  TRACE_EXTRACTION_FIELDS,
  type AttributePathRow,
  type FieldRuleFormState,
  type TraceExtractionField,
  type TraceExtractionFormState,
} from "../lib/trace-extraction-form";

export interface TraceExtractionSectionProps {
  stream: LogStream;
  /** False for read-only viewers: inputs disabled, no save. */
  canManage: boolean;
}

/** Display label + example copy per field. */
const FIELD_META: Record<
  TraceExtractionField,
  { label: string; pathExample: string; regexExample: string }
> = {
  traceId: {
    label: "Trace ID",
    pathExample: "ctx.trace_id",
    regexExample: "trace_id=([0-9a-f]+)",
  },
  spanId: {
    label: "Step ID",
    pathExample: "ctx.span_id",
    regexExample: "span_id=([0-9a-f]+)",
  },
};

/**
 * One field's editor (attribute paths + a body regex). Kept local so the two
 * fields share exactly one layout.
 */
function FieldRuleEditor({
  field,
  form,
  disabled,
  onChange,
  mintId,
}: {
  field: TraceExtractionField;
  form: FieldRuleFormState;
  disabled: boolean;
  onChange: (next: FieldRuleFormState) => void;
  mintId: () => string;
}) {
  const meta = FIELD_META[field];
  const setPaths = (attributePaths: AttributePathRow[]) =>
    onChange({ ...form, attributePaths });

  return (
    <Panel surface="inset" className="space-y-3">
      <Label>{meta.label}</Label>
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">
          Where it stands in the attributes of a line. The first one found is
          used, for example <code>{meta.pathExample}</code>.
        </p>
        <div className="space-y-2">
          {form.attributePaths.map((row) => (
            <div key={row.id} className="flex items-center gap-2">
              <Input
                value={row.path}
                disabled={disabled}
                placeholder={meta.pathExample}
                aria-label={`${meta.label} attribute`}
                className="min-w-0 flex-1 font-mono text-xs"
                onChange={(e) =>
                  setPaths(
                    form.attributePaths.map((r) =>
                      r.id === row.id ? { ...r, path: e.target.value } : r,
                    ),
                  )
                }
              />
              <DeleteIconButton
                type="button"
                disabled={disabled}
                label={`Remove ${meta.label} attribute`}
                onClick={() =>
                  setPaths(form.attributePaths.filter((r) => r.id !== row.id))
                }
              />
            </div>
          ))}
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={
            disabled || form.attributePaths.length >= MAX_TRACE_EXTRACTION_PATHS
          }
          onClick={() =>
            setPaths([...form.attributePaths, { id: mintId(), path: "" }])
          }
        >
          <Plus className="size-4" />
          Add an attribute
        </Button>
      </div>

      <div className="space-y-2">
        <Label className="text-xs font-medium text-muted-foreground" optional>
          Regular expression
        </Label>
        <p className="text-xs text-muted-foreground">
          Used on the message when no attribute holds it. The part in brackets is
          the ID, for example <code>{meta.regexExample}</code>.
        </p>
        <Input
          value={form.bodyRegex}
          disabled={disabled}
          placeholder={meta.regexExample}
          aria-label={`${meta.label} regular expression`}
          className="font-mono text-xs"
          onChange={(e) => onChange({ ...form, bodyRegex: e.target.value })}
        />
      </div>
    </Panel>
  );
}

/**
 * Per-stream trace-correlation extraction rules for sources that don't emit W3C
 * ids natively (plain-text lines, syslog, arbitrary JSON). For each of trace id
 * and span id, an ordered list of attribute paths plus an optional body regex.
 * Persists into the stream's `config.traceExtraction` via the shared
 * `updateStream` merge; clearing every field stores an empty object so a
 * previous rule set is removed. Gated on the contract-derived `updateStream`
 * verdict; backend zod validation errors (a body regex that does not compile or
 * lacks a capture group) surface as a save toast.
 */
export function TraceExtractionSection({
  stream,
  canManage,
}: TraceExtractionSectionProps) {
  const client = usePluginClient(LogstreamApi);
  // Seeded once per stream id: a background refetch never clobbers edits.
  const editor = useEditorForm<LogStream, TraceExtractionFormState>({
    data: stream,
    key: (s) => s.id,
    toForm: (s) => traceExtractionToForm(s.config.traceExtraction),
    initial: traceExtractionToForm(stream.config.traceExtraction),
  });
  const { form, setForm } = editor;
  // Fresh ids for rows added after the initial seed (which uses index ids).
  const nextId = useRef(0);
  const mintId = () => `path-new-${nextId.current++}`;

  const updateMutation = client.updateStream.useGatedMutation({
    toast: { fail: "Could not save how to find the trace" },
    gateInput: { id: stream.id },
  });

  const { pending } = useStreamSettingsPart({
    id: "trace-ids",
    dirty: editor.dirty,
    canSave: canManage,
    reset: editor.reset,
    // `{}` (not undefined) clears any previously-saved rules, since the config
    // merge replaces the key with whatever we send.
    save: () =>
      editor.submit((value) =>
        updateMutation.mutateAsync({
          id: stream.id,
          body: { config: { traceExtraction: formToTraceExtraction(value) ?? {} } },
        }),
      ),
  });
  const disabled = !canManage || pending;

  return (
    <SettingsSection
      id="trace-correlation"
      title="Find the trace of a line"
      description={
        <>
          Read the trace ID from logs that do not send it on their own, such as
          plain text or syslog. A line that already has one keeps it.
        </>
      }
    >
      <div className="space-y-4">
        {TRACE_EXTRACTION_FIELDS.map((field) => (
          <FieldRuleEditor
            key={field}
            field={field}
            form={form[field]}
            disabled={disabled}
            mintId={mintId}
            onChange={(next) => setForm((f) => ({ ...f, [field]: next }))}
          />
        ))}
      </div>
    </SettingsSection>
  );
}
