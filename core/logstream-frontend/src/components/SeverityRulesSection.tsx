import { useRef } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { useStreamSettingsPart } from "@checkstack/telemetry-frontend";
import {
  Input,
  Label,
  Button,
  DeleteIconButton,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  useEditorForm,
  SettingsSection,
} from "@checkstack/ui";
import {
  LogstreamApi,
  SEVERITY_BANDS,
  type LogStream,
  type SeverityBand,
} from "@checkstack/logstream-common";
import { Plus } from "lucide-react";
import { severityBandLabel } from "../lib/severity-tone";
import { truncatePatternLabel } from "../health-options-resolvers";
import {
  formToSeverityRules,
  severityRulesToForm,
  type PatternOverrideRow,
  type SeverityRulesFormState,
  type ValueMapRow,
} from "../lib/severity-rules-form";

export interface SeverityRulesSectionProps {
  stream: LogStream;
  /** False for read-only viewers: inputs disabled, no save. */
  canManage: boolean;
}

/** Narrow a Select's string value to a band without a type cast. */
function toBand(value: string): SeverityBand | null {
  return SEVERITY_BANDS.find((band) => band === value) ?? null;
}

/** Band picker shared by both editors. */
function BandSelect({
  value,
  onChange,
  disabled,
  ariaLabel,
}: {
  value: SeverityBand;
  onChange: (band: SeverityBand) => void;
  disabled: boolean;
  ariaLabel: string;
}) {
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        const band = toBand(next);
        if (band) onChange(band);
      }}
      disabled={disabled}
    >
      <SelectTrigger className="w-32 shrink-0" aria-label={ariaLabel}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {SEVERITY_BANDS.map((band) => (
          <SelectItem key={band} value={band}>
            {severityBandLabel(band)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Per-stream severity remapping. Two editors folded into one card:
 * - by level: re-band a raw source severity value (for apps that log at the
 *   "wrong" level, e.g. errors emitted at INFO);
 * - by pattern: re-band every line of a chosen pattern.
 * Both persist into the stream's `config.severityRules` via the shared
 * `updateStream` merge; clearing every row stores an empty object so a previous
 * mapping is removed. Gated on the contract-derived `updateStream` verdict.
 */
export function SeverityRulesSection({
  stream,
  canManage,
}: SeverityRulesSectionProps) {
  const client = usePluginClient(LogstreamApi);
  // Seeded once per stream id: a background refetch never clobbers edits.
  const editor = useEditorForm<LogStream, SeverityRulesFormState>({
    data: stream,
    key: (s) => s.id,
    toForm: (s) => severityRulesToForm(s.config.severityRules),
    initial: severityRulesToForm(stream.config.severityRules),
  });
  const { form, setForm } = editor;
  // Fresh ids for rows added after the initial seed (which uses index ids).
  const nextId = useRef(0);
  const mintId = (prefix: string) => `${prefix}-new-${nextId.current++}`;

  // Picker options only: an unread list offers no patterns to choose.
  const patternsRead = client.listPatterns.useGatedQuery({
    streamId: stream.id,
    limit: 500,
  });
  const patterns = readyData(patternsRead);

  const updateMutation = client.updateStream.useGatedMutation({
    toast: { fail: "Could not save the severity rules" },
    gateInput: { id: stream.id },
  });

  const { pending } = useStreamSettingsPart({
    id: "severity",
    dirty: editor.dirty,
    canSave: canManage,
    reset: editor.reset,
    // `{}` (not undefined) clears any previously-saved rules, since the config
    // merge replaces the key with whatever we send.
    save: () =>
      editor.submit((value) =>
        updateMutation.mutateAsync({
          id: stream.id,
          body: { config: { severityRules: formToSeverityRules(value) ?? {} } },
        }),
      ),
  });
  const disabled = !canManage || pending;

  const setValueMap = (rows: ValueMapRow[]) =>
    setForm((f) => ({ ...f, valueMap: rows }));
  const setOverrides = (rows: PatternOverrideRow[]) =>
    setForm((f) => ({ ...f, patternOverrides: rows }));

  return (
    <SettingsSection
      id="severity-rules"
      title="Change the severity"
      description={
        <>
          Use this when an app logs at the wrong level, for example errors as
          INFO.
        </>
      }
    >
      <div className="space-y-6">
        <div className="space-y-2">
          <Label>By level</Label>
          <p className="text-xs text-muted-foreground">
            Every line the app sends with this level. Upper and lower case are the
            same.
          </p>
          <div className="space-y-2">
            {form.valueMap.map((row) => (
              <div key={row.id} className="flex items-center gap-2">
                <Input
                  value={row.value}
                  disabled={disabled}
                  placeholder="INFO"
                  aria-label="Level in the log line"
                  className="min-w-0 flex-1"
                  onChange={(e) =>
                    setValueMap(
                      form.valueMap.map((r) =>
                        r.id === row.id ? { ...r, value: e.target.value } : r,
                      ),
                    )
                  }
                />
                <span className="shrink-0 text-xs text-muted-foreground">
                  counts as
                </span>
                <BandSelect
                  value={row.band}
                  disabled={disabled}
                  ariaLabel="Counts as"
                  onChange={(band) =>
                    setValueMap(
                      form.valueMap.map((r) =>
                        r.id === row.id ? { ...r, band } : r,
                      ),
                    )
                  }
                />
                <DeleteIconButton
                  type="button"
                  disabled={disabled}
                  label="Remove"
                  onClick={() =>
                    setValueMap(form.valueMap.filter((r) => r.id !== row.id))
                  }
                />
              </div>
            ))}
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={disabled}
            onClick={() =>
              setValueMap([
                ...form.valueMap,
                { id: mintId("value"), value: "", band: "error" },
              ])
            }
          >
            <Plus className="size-4" />
            Add a level
          </Button>
        </div>

        <div className="space-y-2">
          <Label>By pattern</Label>
          <p className="text-xs text-muted-foreground">
            Every line of one pattern, whatever level it was sent with.
          </p>
          <div className="space-y-2">
            {form.patternOverrides.map((row) => (
              <div key={row.id} className="flex items-center gap-2">
                <Select
                  value={row.patternId || null}
                  disabled={disabled}
                  onValueChange={(patternId) =>
                    setOverrides(
                      form.patternOverrides.map((r) =>
                        r.id === row.id ? { ...r, patternId } : r,
                      ),
                    )
                  }
                >
                  <SelectTrigger
                    className="min-w-0 flex-1"
                    aria-label="Pattern"
                  >
                    <SelectValue placeholder="Choose a pattern" />
                  </SelectTrigger>
                  <SelectContent>
                    {(patterns ?? []).map((pattern) => (
                      <SelectItem key={pattern.id} value={pattern.id}>
                        <span className="font-mono text-xs">
                          {truncatePatternLabel(pattern.template)}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className="shrink-0 text-xs text-muted-foreground">
                  counts as
                </span>
                <BandSelect
                  value={row.band}
                  disabled={disabled}
                  ariaLabel="Counts as"
                  onChange={(band) =>
                    setOverrides(
                      form.patternOverrides.map((r) =>
                        r.id === row.id ? { ...r, band } : r,
                      ),
                    )
                  }
                />
                <DeleteIconButton
                  type="button"
                  disabled={disabled}
                  label="Remove"
                  onClick={() =>
                    setOverrides(
                      form.patternOverrides.filter((r) => r.id !== row.id),
                    )
                  }
                />
              </div>
            ))}
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={disabled}
            onClick={() =>
              setOverrides([
                ...form.patternOverrides,
                { id: mintId("pattern"), patternId: "", band: "error" },
              ])
            }
          >
            <Plus className="size-4" />
            Add a pattern
          </Button>
        </div>
      </div>
    </SettingsSection>
  );
}
