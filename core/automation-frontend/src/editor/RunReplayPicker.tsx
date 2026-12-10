import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
  cn,
} from "@checkstack/ui";
import { AutomationApi } from "@checkstack/automation-common";
import { extractErrorMessage } from "@checkstack/common";
import { useAutomationRegistry } from "./registry-context";
import {
  buildRunOptions,
  choiceFromKey,
  choiceKey,
  describeExampleSource,
} from "./example-data.logic";

const RECENT_RUNS = 25;

/**
 * The editor-level "Example data" picker: latest run, one of the recent runs,
 * or the schema example. Bound to the shared choice in the registry context,
 * so the editor bar and the script test panel's "Load from run" slot show and
 * change the SAME choice; every test tool re-seeds from it.
 *
 * Lives in automation-frontend (owns the RPC); `@checkstack/ui` stays
 * plugin-agnostic and only renders it through the `runPicker` slot.
 */
export const ExampleDataPicker: React.FC<{
  /** Small trigger for the script panel's toolbar. */
  compact?: boolean;
  id?: string;
}> = ({ compact, id }) => {
  const client = usePluginClient(AutomationApi);
  const { automationId, exampleChoice, setExampleChoice, exampleScope } =
    useAutomationRegistry();

  const runsQuery = client.listRuns.useQuery(
    { automationId: automationId ?? "", limit: RECENT_RUNS },
    { enabled: Boolean(automationId) },
  );
  const runs = React.useMemo(
    () => runsQuery.data?.items ?? [],
    [runsQuery.data],
  );
  const runOptions = React.useMemo(
    () =>
      buildRunOptions({ runs, choice: exampleChoice, result: exampleScope }),
    [runs, exampleChoice, exampleScope],
  );

  if (!automationId) return null;

  return (
    <Select
      value={choiceKey({ choice: exampleChoice })}
      onValueChange={(key) => setExampleChoice(choiceFromKey({ key }))}
    >
      <SelectTrigger
        id={id}
        aria-label="Example data"
        className={cn(compact ? "h-7 w-[200px] text-xs" : "h-8 w-[260px] text-xs")}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="latest">Latest run</SelectItem>
        <SelectItem value="schema">Schema example</SelectItem>
        {runOptions.length > 0 && (
          <>
            <SelectSeparator />
            <SelectGroup>
              <SelectLabel className="text-xs">Past runs</SelectLabel>
              {runOptions.map((option) => (
                <SelectItem key={option.key} value={option.key}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </>
        )}
      </SelectContent>
    </Select>
  );
};

/**
 * The editor bar above the triggers: the shared picker plus a plain sentence
 * saying where the values come from (and a warning when a picked run is gone).
 * Hidden for an unsaved automation, which has no runs.
 */
export const ExampleDataBar: React.FC = () => {
  const { automationId, exampleChoice, exampleScope, exampleLoading } =
    useAutomationRegistry();
  if (!automationId) return null;
  const source = describeExampleSource({
    choice: exampleChoice,
    result: exampleScope,
    loading: exampleLoading,
  });
  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-card px-3 py-2"
      data-testid="example-data-bar"
    >
      <label htmlFor="example-data-picker" className="text-xs font-medium">
        Example data
      </label>
      <ExampleDataPicker id="example-data-picker" />
      <p
        role="status"
        className={cn(
          "min-w-0 flex-1 text-xs",
          source.tone === "warning" ? "text-status-warn" : "text-muted-foreground",
        )}
      >
        {source.text}
      </p>
    </div>
  );
};

/**
 * "Load from run" for the script test panel. No state of its own: it is the
 * shared {@link ExampleDataPicker}; the panel re-seeds its sample context
 * whenever the shared choice changes.
 */
export const RunReplayPicker: React.FC = () => <ExampleDataPicker compact />;

/** Format a replay-load error for surfacing in the panel. */
export function formatReplayError(error: unknown): string {
  return `Failed to load run scope: ${extractErrorMessage(error)}`;
}
