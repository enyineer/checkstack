import React from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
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
  Label,
  Panel,
} from "@checkstack/ui";
import { AutomationApi } from "@checkstack/automation-common";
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
 * or a made-up example. Bound to the shared choice in the registry context,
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

  // Picker options: without readable runs only "Latest" and the made-up example remain.
  const runsQuery = client.listRuns.useGatedQuery(
    { automationId: automationId ?? "", limit: RECENT_RUNS },
    { enabled: Boolean(automationId) },
  );
  const runsData = readyData(runsQuery);
  const runs = React.useMemo(() => runsData?.items ?? [], [runsData]);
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
      <SelectTrigger controlSize="sm"
        id={id}
        aria-label="Example data"
        className={cn(compact ? "w-[200px] text-xs" : "w-[260px] text-xs")}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="latest">Latest run</SelectItem>
        <SelectItem value="schema">Made-up example</SelectItem>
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
    <Panel
      padding="none"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2"
      data-testid="example-data-bar"
    >
      <Label htmlFor="example-data-picker" className="leading-normal text-xs font-medium">
        Example data
      </Label>
      <ExampleDataPicker id="example-data-picker" />
      <p
        role="status"
        className={cn(
          "min-w-0 basis-full text-xs sm:flex-1 sm:basis-0",
          source.tone === "warning" ? "text-status-degraded-text" : "text-muted-foreground",
        )}
      >
        {source.text}
      </p>
    </Panel>
  );
};

/**
 * "Load from run" for the script test panel. No state of its own: it is the
 * shared {@link ExampleDataPicker}; the panel re-seeds its sample context
 * whenever the shared choice changes.
 */
export const RunReplayPicker: React.FC = () => <ExampleDataPicker compact />;
