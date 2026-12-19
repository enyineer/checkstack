import type { FieldRendererProps } from "@checkstack/frontend-api";
import { SampleRateInput } from "@checkstack/telemetry-frontend";
import {
  TraceSamplingConfigSchema,
  type TraceSamplingConfig,
} from "@checkstack/tracestream-common";
import { Checkbox, DurationInput, FormRow, NumberInput, Label } from "@checkstack/ui";
import { describeSamplingPolicy } from "../lib/sampling-copy";
import { DEFAULT_SLOW_TRACE_THRESHOLD_MS, resolveSamplingPolicy } from "../lib/sampling-policy.logic";

/**
 * The renderer of the `tracestream.sampling-policy` field kind: the
 * tail-sampling rules with a plain-language summary of what is kept. Off
 * rules store `null`, exactly as the API does.
 */
export function SamplingPolicyField({
  id,
  value,
  onChange,
  disabled,
}: FieldRendererProps<TraceSamplingConfig>) {
  const policy = resolveSamplingPolicy(value);
  const set = (patch: Partial<TraceSamplingConfig>) =>
    onChange(TraceSamplingConfigSchema.parse({ ...policy, ...patch }));
  const slowOn = policy.slowTraceThresholdMs !== null;
  const capOn = policy.maxRetainedTracesPerHour !== null;

  return (
    <div id={id} className="space-y-4 rounded-md border border-border bg-card p-4">
      <ul className="space-y-1 text-sm text-muted-foreground">
        {describeSamplingPolicy(policy).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>

      <Label className="font-normal leading-normal flex items-center gap-2 text-sm">
        <Checkbox
          checked={policy.keepErrorTraces}
          disabled={disabled}
          onCheckedChange={(checked) => set({ keepErrorTraces: checked })}
        />
        Keep every trace with an error
      </Label>

      <div className="space-y-2">
        <Label className="font-normal leading-normal flex items-center gap-2 text-sm">
          <Checkbox
            checked={slowOn}
            disabled={disabled}
            onCheckedChange={(checked) =>
              set({ slowTraceThresholdMs: checked ? DEFAULT_SLOW_TRACE_THRESHOLD_MS : null })
            }
          />
          Keep slow traces
        </Label>
        {slowOn && (
          <FormRow label="Slower than" htmlFor={`${id}-slow`} size="sm">
            <DurationInput
              id={`${id}-slow`}
              storedAs="ms"
              presets={["500ms", "1s", "5s"]}
              max="1h"
              value={policy.slowTraceThresholdMs ?? undefined}
              onChange={(next) =>
                set({ slowTraceThresholdMs: next ?? DEFAULT_SLOW_TRACE_THRESHOLD_MS })
              }
              disabled={disabled}
            />
          </FormRow>
        )}
      </div>

      <FormRow
        label="Baseline sample rate"
        htmlFor={`${id}-baseline`}
        hint="Share of the remaining traces kept as a baseline."
        size="sm"
      >
        <SampleRateInput
          id={`${id}-baseline`}
          value={policy.baselineSampleRate}
          onChange={(next) => set({ baselineSampleRate: next ?? 0 })}
          disabled={disabled}
        />
      </FormRow>

      <div className="space-y-2">
        <Label className="font-normal leading-normal flex items-center gap-2 text-sm">
          <Checkbox
            checked={capOn}
            disabled={disabled}
            onCheckedChange={(checked) =>
              set({ maxRetainedTracesPerHour: checked ? 1000 : null })
            }
          />
          Cap retained traces per hour
        </Label>
        {capOn && (
          <FormRow
            label="Max retained traces"
            htmlFor={`${id}-cap`}
            hint="Overflow keeps a summary only."
            size="sm"
          >
            <NumberInput
              id={`${id}-cap`}
              value={policy.maxRetainedTracesPerHour ?? undefined}
              onChange={(next) => set({ maxRetainedTracesPerHour: next ?? 1000 })}
              min={1}
              max={10_000_000}
              integer
              unit="traces/h"
              disabled={disabled}
            />
          </FormRow>
        )}
      </div>
    </div>
  );
}
