import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  ScriptTestPanel,
  ContextSampleEditor,
  type ResultPick,
  type ScriptTestRenderer,
  type ScriptTestPanelResult,
  type ScriptTestRunArgs,
} from "@checkstack/ui";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import {
  SCRIPT_OUTCOME_NOTES,
  buildScriptTestInput,
  collectorScriptEnvelope,
  invalidInputRun,
  seedSampleContext,
  type CollectorScriptKind,
} from "./script-test.logic";

interface CollectorScriptTestPanelProps {
  kind: CollectorScriptKind;
  script: string;
  /** Live collector config: seeds `context.config`, supplies env/cwd/timeout. */
  config: Record<string, unknown>;
  /** The collector's secret -> env mapping (placeholders or test overrides). */
  secretEnv?: Record<string, string>;
  onPick?: (pick: ResultPick) => void;
}

const CollectorScriptTestPanel: React.FC<CollectorScriptTestPanelProps> = ({
  kind,
  script,
  config,
  secretEnv,
  onPick,
}) => {
  const client = usePluginClient(HealthCheckApi);
  const testMutation = client.testCollectorScript.useMutation();
  const [sampleContext, setSampleContext] = React.useState(() =>
    seedSampleContext({ config }),
  );

  const handleRun = React.useCallback(
    async ({
      secretOverrides,
    }: ScriptTestRunArgs): Promise<ScriptTestPanelResult> => {
      const built = buildScriptTestInput({
        kind,
        script,
        config,
        sampleContext,
        secretEnv,
        secretOverrides,
      });
      if (!built.ok) return invalidInputRun(built.error);
      return testMutation.mutateAsync(built.input);
    },
    [testMutation, kind, script, config, sampleContext, secretEnv],
  );

  const toEnvelope = React.useCallback(
    (run: ScriptTestPanelResult) => collectorScriptEnvelope({ kind, run }),
    [kind],
  );

  return (
    <ScriptTestPanel
      onRun={handleRun}
      disabled={script.trim().length === 0}
      secretEnv={secretEnv}
      toEnvelope={toEnvelope}
      outcomeNote={SCRIPT_OUTCOME_NOTES[kind]}
      onPick={onPick}
      contextEditor={
        <ContextSampleEditor value={sampleContext} onChange={setSampleContext} />
      }
    />
  );
};

/**
 * Build the {@link ScriptTestRenderer} for the health-check collector
 * editor. Captures the live collector `config` so the auto-seeded sample
 * and the run (env, working directory, timeout) match what the operator is
 * editing. `onPick` makes the result's fields (exit code, success, message,
 * value, ...) pickable: a pick arrives with `sectionId: "result"` and the
 * collector's own field name as the path (`$.exitCode`), so the host can
 * add a rule on that field.
 */
export function createCollectorScriptTestRenderer({
  config,
  onPick,
}: {
  config: Record<string, unknown>;
  onPick?: (pick: ResultPick) => void;
}): ScriptTestRenderer {
  return ({ fieldId, kind, script, secretEnv }) => (
    <CollectorScriptTestPanel
      key={`${fieldId}-test`}
      kind={kind}
      script={script}
      config={config}
      secretEnv={secretEnv}
      onPick={onPick}
    />
  );
}
