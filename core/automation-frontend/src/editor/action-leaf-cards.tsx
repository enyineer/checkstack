import { lineListText, linesOf } from "./line-list.logic";
import React from "react";
import { HelpLabel } from "./HelpLabel";
import { Link } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { integrationRoutes } from "@checkstack/integration-common";
import {
  DurationInput,
  DynamicForm,
  Input,
  Label,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  TemplateValueInput,
  Toggle,
  KeyValueEditor,
  customShellEnvVars,
  type ShellEnvVar,
  type TemplateCompletionProvider,
  type VariableNode,
  IdText,
  Alert,
  AlertContent,
  AlertDescription,
  InlineCode,
  Spinner,
  Textarea,
  EmptyHint,
  linkClass,
} from "@checkstack/ui";
import { useFillStepDefaults } from "./AutomationDefinitionContext";
import {
  AUTOMATION_DURATION_FIELDS,
  type CloseArtifactInput,
  type ConditionGuardInput,
  type ConditionInput,
  type FindArtifactInput,
  type DelayInput,
  type ProviderAction,
  type SetSubjectInput,
  type StopInput,
  type VariablesInput,
  type WaitForTriggerInput,
  type WaitUntilInput,
} from "@checkstack/automation-common";
import { DELAY_MODE_LABELS, optionsOf, type DelayMode } from "./select-options";
import { useAutomationRegistry } from "./registry-context";
import { ItemPicker } from "./ItemPicker";
import { ConditionEditor } from "./ConditionEditor";
import { TriggerFilterField } from "./TriggerFilterField";
import { useActionOptionResolvers } from "./useActionOptionResolvers";
import { automationScriptTestRenderer } from "./ScriptTestRenderer";
import { StepTestPanel } from "./StepTestPanel";
import { hasOwnScriptTest } from "./step-test.logic";
import {
  useScriptPackageTypeAcquisition,
  useSdkTypeInjection,
} from "@checkstack/script-packages-frontend";
import { useSecretNames } from "@checkstack/secrets-frontend";
import { generateSecretEnvTypes, secretEnvEnvNames } from "../script-context";

/**
 * Provider action body. Picks an action id from `listActions()` then
 * renders the action's `configJsonSchema` via `DynamicForm`. The staged
 * `completionProvider` (template mode) is handed to DynamicForm so every
 * plain string config field (e.g. a log action's `message`) gets inline
 * `{{ … }}` field / comparator / value / filter autocomplete;
 * `templateProperties` still feeds the Monaco-backed multi-type editor
 * fields.
 */
export const ProviderActionBody: React.FC<{
  value: ProviderAction;
  onChange: (next: ProviderAction) => void;
  templateProperties: Array<{ path: string; type: string; description?: string }>;
  completionProvider: TemplateCompletionProvider;
  /**
   * Monaco `declare const context: …` lib for inline-script action
   * editors (`Run script (TypeScript)`), so `context.trigger.payload`
   * is typed as the automation's trigger union instead of an untyped
   * default.
   */
  typeDefinitions: string;
  /**
   * `$CHECKSTACK_*` env var names for the shell script editor's `$`
   * autocomplete — the names the backend injects from the run scope.
   */
  shellEnvVars: ShellEnvVar[];
  // Accepted for a uniform body signature, but unused: the action is fixed
  // once created (no switcher), and `DynamicForm` has no read-only mode yet,
  // so there is nothing here to disable.
  disabled?: boolean;
}> = ({
  value,
  onChange,
  templateProperties,
  completionProvider,
  typeDefinitions,
  shellEnvVars,
}) => {
  const { actions, loading } = useAutomationRegistry();
  // Lazy ATA: the editor fetches + registers the `.d.ts` of any npm package
  // the script imports (incl. its `@types/*` companion), so
  // `import { debounce } from "lodash"` autocompletes. Coexists with the
  // scope-derived `context` ambient types already threaded down.
  // `importablePackages` drives import-specifier name completion (the package
  // name itself) before any module is registered.
  const { acquireTypes, acquireResetKey, importablePackages } =
    useScriptPackageTypeAcquisition();
  // SDK editor types so `@checkstack/sdk/integration` imports resolve.
  const { sdkTypes, sdkTypesResetKey } = useSdkTypeInjection();
  // Secret names (never values) for the secret -> env mapping editor's
  // ${{ secrets.* }} autocomplete.
  const { secretNames } = useSecretNames();
  // The shell script action exposes a user-editable `env` field; surface
  // its keys as `$`-completions alongside the run-scope `$CHECKSTACK_*`
  // vars (memoized so the editor's completion provider isn't re-registered
  // on every keystroke).
  const mergedShellEnvVars = React.useMemo(
    // User's own declared `env` keys first (most relevant), then the
    // run-scope `$CHECKSTACK_*` vars — the suggest list orders by insertion.
    () => [...customShellEnvVars(value.config.env), ...shellEnvVars],
    [shellEnvVars, value.config.env],
  );
  // The action is chosen up front in the add-step picker and fixed for the
  // life of the step — to use a different action, add a new step and delete
  // this one. So the card just resolves the registry entry and renders its
  // config; there is no in-card action switcher.
  const selected = actions.find((action) => action.qualifiedId === value.action);
  // Type the inline TS/JS editor's `process.env.<ENV_NAME>` from the action's
  // own `secretEnv` mapping: the declared env-var keys (located by the
  // `x-secret-env` schema annotation, never a hard-coded field name) become
  // ambient `ProcessEnv` members so they autocomplete and are typed `string`.
  // Merged onto the scope-derived `context` types; re-derived when the
  // secretEnv keys change (or the action's schema does). Coexists with
  // @types/node's existing index signature — this only adds known keys.
  const mergedTypeDefinitions = React.useMemo(() => {
    const envNames = secretEnvEnvNames({
      configSchema: selected?.configSchema,
      config: value.config,
    });
    const secretEnvLib = generateSecretEnvTypes({ envNames });
    return [typeDefinitions, secretEnvLib].filter(Boolean).join("\n\n");
  }, [typeDefinitions, selected?.configSchema, value.config]);
  // Connection-backed actions (Jira / Teams / Webex) declare a
  // `connectionProviderId`; the bridge turns their `x-options-resolver`
  // fields into a live connection picker + cascading provider dropdowns.
  // Non-connection actions get an empty map (no-op) since the id is absent.
  const optionsResolvers = useActionOptionResolvers(
    selected?.connectionProviderId,
  );

  const fillStepDefaults = useFillStepDefaults({ typeKey: "action", type: value.action, config: value.config });
  if (!selected) {
    // Registry still loading vs. a genuinely unresolvable action id. The
    // latter can't be fixed in place (no switcher), so point the operator at
    // the add-a-new-step path.
    return loading ? (
      <Spinner label="Loading action…" />
    ) : (
      <Alert tone="danger">
        <AlertContent>
          <AlertDescription>
            Unknown action{" "}
            <InlineCode>{value.action || "(none)"}</InlineCode>. Delete this
            step and add a new one.
          </AlertDescription>
        </AlertContent>
      </Alert>
    );
  }

  return (
    <div className="space-y-3">
      {selected.consumes && selected.consumes.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Consumes:{" "}
          <code className="font-mono">{selected.consumes.join(", ")}</code>
        </p>
      )}
      <div className="space-y-1">
        <span className="block text-xs font-medium text-muted-foreground">
          Configuration
        </span>
        {selected.connectionProviderId && (
          <p className="text-xs text-muted-foreground">
            Connections are managed under{" "}
            <Link
              to={resolveRoute(integrationRoutes.routes.list)}
              className={linkClass}
            >
              Integrations
            </Link>
            . Create one there if the picker is empty.
          </p>
        )}
      </div>
      <DynamicForm
        schema={selected.configSchema}
        value={value.config}
        onValueChange={(next) => onChange({ ...value, config: next })}
        onDefaultsFilled={fillStepDefaults}
        optionsResolvers={optionsResolvers}
        templateProperties={templateProperties}
        templateCompletionProvider={completionProvider}
        typeDefinitions={mergedTypeDefinitions}
        shellEnvVars={mergedShellEnvVars}
        scriptTestRenderer={automationScriptTestRenderer}
        secretNames={secretNames}
        acquireTypes={acquireTypes}
        acquireResetKey={acquireResetKey}
        sdkTypes={sdkTypes}
        sdkTypesResetKey={sdkTypesResetKey}
        importablePackages={importablePackages}
      />
      {!hasOwnScriptTest(selected.configSchema) && (
        <StepTestPanel
          action={value}
          supportsDryRun={selected.supportsDryRun === true}
        />
      )}
    </div>
  );
};

export const VariablesActionBody: React.FC<{
  value: VariablesInput;
  onChange: (next: VariablesInput) => void;
  templateProperties: Array<{ path: string; type: string; description?: string }>;
  disabled?: boolean;
}> = ({ value, onChange, templateProperties, disabled }) => {
  const pairs = React.useMemo(
    () =>
      Object.entries(value.variables).map(([key, raw]) => ({
        key,
        value: typeof raw === "string" ? raw : JSON.stringify(raw),
      })),
    [value.variables],
  );

  const handleChange = (
    next: Array<{ key: string; value: string }>,
  ): void => {
    const record: Record<string, unknown> = {};
    for (const pair of next) {
      if (!pair.key) continue;
      // Try parsing as JSON; fall back to raw string. Lets the operator
      // write either a literal template `"{{ trigger.payload.x }}"` or
      // a structured value like `42` / `true` / `{...}`.
      try {
        record[pair.key] = JSON.parse(pair.value);
      } catch {
        record[pair.key] = pair.value;
      }
    }
    onChange({ ...value, variables: record });
  };

  return (
    <div className="space-y-1">
      <HelpLabel helpId="action.variables">Variables</HelpLabel>
      <KeyValueEditor
        id="vars"
        value={pairs}
        onValueChange={handleChange}
        keyPlaceholder="name"
        valuePlaceholder='"literal" or {{ template }}'
        templateProperties={templateProperties}
      />
      <p className="text-xs text-muted-foreground">
        Values parsed as JSON when possible; otherwise treated as a string
        / template. Disabled state from the parent card is honored.
      </p>
      {disabled && (
        <p className="text-xs italic text-muted-foreground">
          Read-only.
        </p>
      )}
    </div>
  );
};

export const StopActionBody: React.FC<{
  value: StopInput;
  onChange: (next: StopInput) => void;
  disabled?: boolean;
}> = ({ value, onChange, disabled }) => (
  <div className="space-y-3">
    <div className="space-y-1">
      <HelpLabel helpId="action.stop">Reason</HelpLabel>
      <Input
        value={value.stop.reason ?? ""}
        onChange={(event) =>
          onChange({
            ...value,
            stop: { ...value.stop, reason: event.target.value || undefined },
          })
        }
        placeholder="e.g. Stopping because the incident is resolved"
        disabled={disabled}
      />
    </div>
    <div className="flex items-center justify-between gap-3">
      <Label className="text-xs">Mark run as failed</Label>
      <Toggle
        ariaLabel="Mark run as failed"
        checked={value.stop.error === true}
        onCheckedChange={(error) =>
          onChange({ ...value, stop: { ...value.stop, error } })
        }
        disabled={disabled}
      />
    </div>
  </div>
);

/**
 * `set_subject` card: make the run about the systems of an earlier step's
 * output (`from`) or a list of system ids (`systems`), replacing or adding
 * to what the run is about.
 */
export const SetSubjectActionBody: React.FC<{
  value: SetSubjectInput;
  onChange: (next: SetSubjectInput) => void;
  completionProvider: TemplateCompletionProvider;
  disabled?: boolean;
}> = ({ value, onChange, completionProvider, disabled }) => {
  const [systemsDraft, setSystemsDraft] = React.useState<string>();
  const config = value.set_subject;
  const source = config.systems === undefined ? "from" : "systems";
  const mode = config.mode ?? "replace";
  const update = (next: SetSubjectInput["set_subject"]) =>
    onChange({ ...value, set_subject: next });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <HelpLabel helpId="action.setSubject" subject="Set this run's system">
          Systems from
        </HelpLabel>
        <SegmentedControl
          size="sm"
          ariaLabel="Systems from"
          value={source}
          onValueChange={(next) =>
            update(
              next === "from"
                ? { from: "", mode }
                : { systems: [], mode },
            )
          }
          options={[
            { value: "from", label: "An earlier step's output", disabled },
            { value: "systems", label: "A list of systems", disabled },
          ]}
        />
      </div>
      {source === "from" ? (
        <div className="space-y-1">
          <Label className="text-xs">Step output</Label>
          <TemplateValueInput
            value={config.from ?? ""}
            onValueChange={(next) => update({ from: next, mode })}
            placeholder="e.g. {{ artifacts.open_incident.incident }}"
            completionProvider={completionProvider}
            disabled={disabled}
          />
          <p className="text-xs text-muted-foreground">
            The systems that output refers to (for example an incident&apos;s
            affected systems) become this run&apos;s systems.
          </p>
        </div>
      ) : (
        <div className="space-y-1">
          <Label className="text-xs">System ids, one per line</Label>
          <Textarea
            className="min-h-16 font-mono text-xs"
            value={lineListText({
              draft: systemsDraft,
              lines: config.systems ?? [],
            })}
            onChange={(event) => {
              setSystemsDraft(event.target.value);
              update({ systems: linesOf({ text: event.target.value }), mode });
            }}
            placeholder={"{{ trigger.payload.systemIds }}"}
            disabled={disabled}
          />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Label className="text-xs">Systems it had before</Label>
        <SegmentedControl
          size="sm"
          ariaLabel="Systems it had before"
          value={mode}
          onValueChange={(next) => update({ ...config, mode: next })}
          options={[
            { value: "replace", label: "Replace", title: "The run is about these systems only.", disabled },
            { value: "add", label: "Add", title: "Keep the run's current systems and add these.", disabled },
          ]}
        />
      </div>
    </div>
  );
};

type FindSource = "this_automation" | "any_automation" | "one";
type FindAbout = "subject" | "key" | "any";

/**
 * `find_artifact` card: look up the newest artifact an earlier run produced
 * (this automation, any readable automation, or one automation), optionally
 * about this run's system or a key, open or closed. The match is read as
 * `artifacts.<id>.<name>`.
 */
export const FindArtifactActionBody: React.FC<{
  value: FindArtifactInput;
  onChange: (next: FindArtifactInput) => void;
  completionProvider: TemplateCompletionProvider;
  disabled?: boolean;
}> = ({ value, onChange, completionProvider, disabled }) => {
  const { artifactTypes } = useAutomationRegistry();
  const config = value.find_artifact;
  const from = config.from ?? "this_automation";
  const source: FindSource =
    from === "this_automation" || from === "any_automation" ? from : "one";
  const about: FindAbout =
    config.key === undefined ? "any" : config.key.trim() === "subject" ? "subject" : "key";
  const selected = artifactTypes.find((type) => type.qualifiedId === config.type);
  const localName = selected
    ? selected.qualifiedId.slice(selected.ownerPluginId.length + 1)
    : "<name>";
  const update = (next: Partial<FindArtifactInput["find_artifact"]>) =>
    onChange({ ...value, find_artifact: { ...config, ...next } });
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <HelpLabel helpId="action.findArtifact" subject="Find a result">
          What to look for
        </HelpLabel>
        <Select
          value={config.type}
          onValueChange={(type) => update({ type })}
          disabled={disabled}
        >
          <SelectTrigger>
            <SelectValue placeholder="Pick one" />
          </SelectTrigger>
          <SelectContent>
            {artifactTypes.map((type) => (
              <SelectItem key={type.qualifiedId} value={type.qualifiedId}>
                {type.displayName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {selected?.closesWhen ? (
          <p className="text-xs text-muted-foreground">
            Closes on its own {selected.closesWhen.description}.
          </p>
        ) : undefined}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Label className="text-xs">Search in</Label>
        <SegmentedControl
          size="sm"
          ariaLabel="Search in"
          value={source}
          onValueChange={(next) =>
            update({ from: next === "one" ? "" : next })
          }
          options={[
            { value: "this_automation", label: "This automation", disabled },
            {
              value: "any_automation",
              label: "Any automation",
              title: "Every automation the service account may see.",
              disabled,
            },
            { value: "one", label: "One automation", disabled },
          ]}
        />
      </div>
      {source === "one" ? (
        <div className="space-y-1">
          <Label className="text-xs">Automation id</Label>
          <Input
            value={from === "one" ? "" : from}
            onChange={(event) => update({ from: event.target.value.trim() })}
            placeholder="The id of the automation that produced it"
            disabled={disabled}
          />
          <p className="text-xs text-muted-foreground">
            The service account must be allowed to see that automation.
          </p>
        </div>
      ) : undefined}
      <div className="flex flex-wrap items-center gap-2">
        <Label className="text-xs">About</Label>
        <SegmentedControl
          size="sm"
          ariaLabel="About"
          value={about}
          onValueChange={(next) =>
            update({
              key: next === "subject" ? "subject" : next === "key" ? "" : undefined,
            })
          }
          options={[
            { value: "subject", label: "This run's system", disabled },
            { value: "key", label: "A key", disabled },
            { value: "any", label: "Anything", disabled },
          ]}
        />
      </div>
      {about === "key" ? (
        <div className="space-y-1">
          <Label className="text-xs">Key</Label>
          <TemplateValueInput
            value={config.key ?? ""}
            onValueChange={(key) => update({ key })}
            placeholder="e.g. {{ trigger.payload.issueKey }}"
            completionProvider={completionProvider}
            disabled={disabled}
          />
        </div>
      ) : undefined}
      <div className="flex flex-wrap items-center gap-2">
        <Label className="text-xs">State</Label>
        <SegmentedControl
          size="sm"
          ariaLabel="State"
          value={config.state ?? "open"}
          onValueChange={(state) => update({ state })}
          options={[
            { value: "open", label: "Open", disabled },
            { value: "closed", label: "Closed", disabled },
            { value: "any", label: "Either", disabled },
          ]}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        The newest match is readable as{" "}
        <IdText value={`{{ artifacts.${value.id ?? "<id>"}.${localName} }}`} />; it is empty
        when nothing matches.
      </p>
    </div>
  );
};

/**
 * `close_artifact` card: mark an artifact of this automation closed, named
 * like any artifact reference (`{{ artifacts.<id>.<name> }}`).
 */
export const CloseArtifactActionBody: React.FC<{
  value: CloseArtifactInput;
  onChange: (next: CloseArtifactInput) => void;
  completionProvider: TemplateCompletionProvider;
  disabled?: boolean;
}> = ({ value, onChange, completionProvider, disabled }) => (
  <div className="space-y-1">
    <HelpLabel helpId="action.closeArtifact" subject="Close a result">
      Which result
    </HelpLabel>
    <TemplateValueInput
      value={value.close_artifact.artifact}
      onValueChange={(artifact) => onChange({ ...value, close_artifact: { artifact } })}
      placeholder="e.g. {{ artifacts.open_issue.issue }}"
      completionProvider={completionProvider}
      disabled={disabled}
    />
    <p className="text-xs text-muted-foreground">
      Later runs no longer find it as open. Nothing happens when there is none
      or it is done already.
    </p>
  </div>
);

export const DelayActionBody: React.FC<{
  value: DelayInput;
  onChange: (next: DelayInput) => void;
  completionProvider: TemplateCompletionProvider;
  disabled?: boolean;
}> = ({ value, onChange, completionProvider, disabled }) => {
  const delay = value.delay;
  const mode: DelayMode = "template" in delay ? "template" : "fixed";
  const baseId = React.useId();

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <HelpLabel helpId="action.delay" subject="Delay" htmlFor={`${baseId}-mode`}>
          Wait for
        </HelpLabel>
        <Select
          value={mode}
          onValueChange={(next) => {
            if (next === "fixed") {
              onChange({ ...value, delay: { seconds: 30 } });
            } else {
              onChange({ ...value, delay: { template: "" } });
            }
          }}
          disabled={disabled}
        >
          <SelectTrigger controlSize="sm" id={`${baseId}-mode`} className="w-40 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {optionsOf(DELAY_MODE_LABELS).map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {"template" in delay ? (
        <div className="space-y-1">
          <Label className="text-xs">How many seconds, as a template</Label>
          <TemplateValueInput
            value={delay.template}
            onValueChange={(next) =>
              onChange({ ...value, delay: { template: next } })
            }
            placeholder="e.g. {{ trigger.payload.delaySeconds }}"
            completionProvider={completionProvider}
            disabled={disabled}
          />
        </div>
      ) : (
        <DurationInput
          {...AUTOMATION_DURATION_FIELDS.delay}
          value={delay.seconds}
          onValueChange={(next: number | null) =>
            onChange({ ...value, delay: { seconds: next ?? 0 } })
          }
          unitAriaLabel="Delay unit"
          disabled={disabled}
        />
      )}
    </div>
  );
};

/**
 * The optional `timeout_seconds` of a wait step: off means wait forever. On,
 * the unit-aware duration input with the schema's bounds and quick picks.
 */
const WaitTimeoutField: React.FC<{
  value: number | undefined;
  onChange: (next: number | undefined) => void;
  disabled?: boolean;
}> = ({ value, onChange, disabled }) => {
  const baseId = React.useId();
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <Toggle
          id={`${baseId}-on`}
          checked={value !== undefined}
          onCheckedChange={(checked) => onChange(checked ? 3600 : undefined)}
          disabled={disabled}
        />
        <Label htmlFor={`${baseId}-on`} className="text-xs">
          Stop waiting after
        </Label>
      </div>
      {value === undefined ? (
        <EmptyHint className="text-xs">No timeout: the run waits until it resumes.</EmptyHint>
      ) : (
        <DurationInput
          id={`${baseId}-value`}
          {...AUTOMATION_DURATION_FIELDS.waitTimeout}
          value={value}
          // A cleared value stays visible with its "at least" message.
          onValueChange={(next: number | null) => onChange(next ?? 0)}
          unitAriaLabel="Timeout unit"
          disabled={disabled}
        />
      )}
    </div>
  );
};

export const WaitForTriggerActionBody: React.FC<{
  value: WaitForTriggerInput;
  onChange: (next: WaitForTriggerInput) => void;
  disabled?: boolean;
}> = ({ value, onChange, disabled }) => {
  const { triggers } = useAutomationRegistry();
  const pickerItems = React.useMemo(
    () =>
      triggers.map((trigger) => ({
        id: trigger.qualifiedId,
        label: trigger.displayName,
        description: trigger.description,
        category: trigger.category,
      })),
    [triggers],
  );

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <HelpLabel helpId="action.waitForTrigger" subject="Wait for event">
          Event to wait for
        </HelpLabel>
        <ItemPicker
          items={pickerItems}
          value={value.wait_for_trigger.event}
          onSelect={(id) =>
            onChange({
              ...value,
              wait_for_trigger: { ...value.wait_for_trigger, event: id },
            })
          }
          placeholder="Pick a trigger event"
          searchFor="events"
          disabled={disabled}
        />
      </div>
      {/* The filter is evaluated against the INCOMING event only (the
          waiting run's vars/artifacts are not in scope), so its field list
          comes from the awaited event's payload. */}
      <TriggerFilterField
        id="wait-for-trigger-filter"
        event={value.wait_for_trigger.event}
        value={value.wait_for_trigger.filter}
        onChange={(next) =>
          onChange({
            ...value,
            wait_for_trigger: { ...value.wait_for_trigger, filter: next },
          })
        }
        disabled={disabled}
      />
      <WaitTimeoutField
        value={value.wait_for_trigger.timeout_seconds}
        onChange={(timeout_seconds) =>
          onChange({
            ...value,
            wait_for_trigger: { ...value.wait_for_trigger, timeout_seconds },
          })
        }
        disabled={disabled}
      />
      <div className="space-y-1">
        <Label className="text-xs" optional>Context key</Label>
        <Input
          value={value.wait_for_trigger.context_key ?? ""}
          onChange={(event) =>
            onChange({
              ...value,
              wait_for_trigger: {
                ...value.wait_for_trigger,
                context_key: event.target.value || undefined,
              },
            })
          }
          placeholder="Defaults to the triggering event's contextKey"
          disabled={disabled}
          className="font-mono text-xs"
        />
      </div>
    </div>
  );
};

export const ConditionGuardActionBody: React.FC<{
  value: ConditionGuardInput;
  onChange: (next: ConditionGuardInput) => void;
  variableNodes: VariableNode[];
  completionProvider: TemplateCompletionProvider;
  disabled?: boolean;
}> = ({ value, onChange, variableNodes, completionProvider }) => (
  <div className="space-y-1">
    <HelpLabel helpId="action.condition">Condition</HelpLabel>
    <ConditionEditor
      value={value.condition}
      onChange={(next: ConditionInput) =>
        onChange({ ...value, condition: next })
      }
      variableNodes={variableNodes}
      completionProvider={completionProvider}
      bare
    />
  </div>
);

/**
 * `wait_until` card — mirrors {@link WaitForTriggerActionBody} but waits on
 * a CONDITION (re-checked on a poll interval) rather than an event. Reuses
 * the expression-based {@link ConditionEditor}; the structured
 * numeric/time/state condition branches arrive with the rest of the
 * sensing-layer editor work.
 */
export const WaitUntilActionBody: React.FC<{
  value: WaitUntilInput;
  onChange: (next: WaitUntilInput) => void;
  variableNodes: VariableNode[];
  completionProvider: TemplateCompletionProvider;
  disabled?: boolean;
}> = ({ value, onChange, variableNodes, completionProvider, disabled }) => {
  const wu = value.wait_until;
  const patch = (next: Partial<WaitUntilInput["wait_until"]>) =>
    onChange({ ...value, wait_until: { ...wu, ...next } });

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <HelpLabel helpId="action.waitUntil">Wait until condition</HelpLabel>
        <ConditionEditor
          value={wu.condition}
          onChange={(next: ConditionInput) => patch({ condition: next })}
          variableNodes={variableNodes}
          completionProvider={completionProvider}
          bare
        />
      </div>
      <WaitTimeoutField
        value={wu.timeout_seconds}
        onChange={(timeout_seconds) => patch({ timeout_seconds })}
        disabled={disabled}
      />
      <div className="flex items-center justify-between gap-3">
        <Label className="text-xs">
          Continue on timeout (off = fail the run on timeout)
        </Label>
        <Toggle
          ariaLabel="Continue on timeout"
          checked={wu.continue_on_timeout ?? true}
          onCheckedChange={(checked) => patch({ continue_on_timeout: checked })}
          disabled={disabled}
        />
      </div>
    </div>
  );
};
