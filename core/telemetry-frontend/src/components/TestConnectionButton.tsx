import { useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { extractErrorMessage, simpleTestEnvelope } from "@checkstack/common";
import { Button, ResultVerdictLine } from "@checkstack/ui";
import { PlugZap, Info } from "lucide-react";
import {
  TelemetryApi,
  type TestSourceConfigResult,
} from "@checkstack/telemetry-common";
import { isVerdictCurrent, testInputKey } from "./test-connection.logic";

export interface TestConnectionButtonProps {
  sourceTypeId: string;
  config: Record<string, unknown>;
  /**
   * When testing an EXISTING source whose secrets read back omitted, pass its
   * id so the backend fills the omitted secret keys from stored values.
   */
  sourceId?: string;
  disabled?: boolean;
}

function summarizeRecordCounts(
  recordCounts: TestSourceConfigResult["recordCounts"],
): string | null {
  if (!recordCounts) return null;
  const parts = Object.entries(recordCounts).map(
    ([signal, count]) => `${count} ${signal}`,
  );
  return parts.length > 0 ? parts.join(", ") : null;
}

/**
 * Dry-run a pull source's config without persisting anything (the editor's
 * "Test connection"). Only meaningful for pull-capable types; the result is
 * shown inline. `testSourceConfig` is `type-scoped` at operate level, so a source
 * operator or manager can run it before an instance exists.
 */
export function TestConnectionButton({
  sourceTypeId,
  config,
  sourceId,
  disabled,
}: TestConnectionButtonProps) {
  const client = usePluginClient(TelemetryApi);
  // Two contract procedures back the one button: a fresh-editor dry run
  // (no id → type-scoped) and a secret-reuse dry run of an existing source
  // (idParam-gated operate on `sourceId`). Pick by whether we have a sourceId.
  const inlineMutation = client.testSourceConfig.useMutation();
  const existingMutation = client.testExistingSource.useMutation();
  const active = sourceId ? existingMutation : inlineMutation;
  // Show a verdict only while the form still holds the tested config.
  const currentKey = testInputKey({ sourceTypeId, config, sourceId });
  const [testedKey, setTestedKey] = useState<string | undefined>();
  const current = isVerdictCurrent({ testedKey, currentKey });
  const result = current ? active.data : undefined;

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={disabled || active.isPending}
        onClick={() => {
          setTestedKey(currentKey);
          if (sourceId) existingMutation.mutate({ sourceTypeId, config, sourceId });
          else inlineMutation.mutate({ sourceTypeId, config });
        }}
      >
        <PlugZap className="size-4" />
        {active.isPending ? "Testing..." : "Test connection"}
      </Button>

      {current && active.isError && (
        <ResultVerdictLine
          subject="Connection test"
          result={simpleTestEnvelope({
            success: false,
            message: extractErrorMessage(active.error) || "Test failed",
          })}
        />
      )}

      {result && <TestResult result={result} />}
    </div>
  );
}

function TestResult({ result }: { result: TestSourceConfigResult }) {
  if (!result.supported) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Info className="size-3.5" aria-hidden />
        This source type does not support connection testing.
      </div>
    );
  }
  const envelope = testSourceEnvelope(result);
  return (
    <div className="space-y-1">
      <ResultVerdictLine subject="Connection test" result={envelope} />
      {result.ok && <p className="text-xs text-muted-foreground">{envelope.summary}.</p>}
    </div>
  );
}

/** The dry run as a verdict: failures carry the message, passes the counts. */
export function testSourceEnvelope(result: TestSourceConfigResult) {
  const counts = summarizeRecordCounts(result.recordCounts);
  return simpleTestEnvelope({
    success: result.ok,
    message: result.ok
      ? counts
        ? `Collected ${counts} in the dry run`
        : (result.message ?? "Connection ok")
      : (result.message ?? "Connection failed"),
  });
}
