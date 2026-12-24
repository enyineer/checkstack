import React from "react";
import { Play } from "lucide-react";
import {
  Button,
  Dialog,
  DialogCancel,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Disclosure,
  FormGrid,
  FormRow,
  Input,
  LoadingSkeleton,
  ResourcePicker,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  Toggle,
  resolveLocalResources,
} from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AutomationApi, type Trigger } from "@checkstack/automation-common";
import { insideSentence, summarizeTrigger } from "../editor/item-summary";
import { describeTarget } from "../editor/outcomes.logic";
import { useTargetNamesOf } from "../editor/target/TargetNamesContext";
import {
  initialRunNowPayload,
  parseRunNowPayload,
  runNowFields,
  setAt,
  triggerOptions,
  valueAt,
  type RunNowField,
} from "../pages/run-now.logic";

export interface RunNowDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  automationId: string;
  /** The automation's triggers (from the committed definition). */
  triggers: ReadonlyArray<Trigger>;
  pending: boolean;
  onRun: (input: { triggerId: string | undefined; payload: Record<string, unknown> }) => void;
}

/** Systems one search of the picker shows. */
const SEARCH_LIMIT = 20;

/**
 * "Run now": which trigger, which system, and the other values of the event.
 * They start from the trigger's latest run (a real event), else from an
 * example. The whole event can be written by hand under "Advanced".
 */
export const RunNowDialog: React.FC<RunNowDialogProps> = ({
  open,
  onOpenChange,
  automationId,
  triggers,
  pending,
  onRun,
}) => {
  const client = usePluginClient(AutomationApi);
  // Only a better start: without them the form starts from an empty event.
  const triggerInfosRead = client.listTriggers.useGatedQuery({}, { enabled: open });
  const recentRunsRead = client.listRuns.useGatedQuery(
    { automationId, limit: 50, offset: 0 },
    { enabled: open },
  );
  const triggerInfos = readyData(triggerInfosRead);
  const recentRuns = readyData(recentRunsRead);
  const loading = triggerInfosRead.state === "loading" || recentRunsRead.state === "loading";
  const nameOfTarget = useTargetNamesOf(triggers);

  const [triggerId, setTriggerId] = React.useState<string | undefined>();
  const [text, setText] = React.useState("{}");
  const [source, setSource] = React.useState<"last-run" | "schema">("schema");

  const selected = triggers.find((t) => (t.id ?? t.event) === triggerId) ?? triggers[0];
  const selectedKey = selected ? (selected.id ?? selected.event) : undefined;
  const infoOf = (event: string) => triggerInfos?.items.find((t) => t.qualifiedId === event);
  const info = selected && infoOf(selected.event);

  // Start over when the dialog opens or the trigger changes, once the example
  // data is there.
  const seededFor = React.useRef<string | undefined>(undefined);
  React.useEffect(() => {
    if (!open) {
      seededFor.current = undefined;
      return;
    }
    if (!selected || !selectedKey || loading) return;
    if (seededFor.current === selectedKey) return;
    seededFor.current = selectedKey;
    const initial = initialRunNowPayload({
      trigger: selected,
      recentRuns: recentRuns?.items ?? [],
      payloadSchema: info?.payloadSchema,
      isOutcome: info?.outcome !== undefined,
    });
    setText(JSON.stringify(initial.payload, undefined, 2));
    setSource(initial.source);
  }, [open, selected, selectedKey, loading, recentRuns, info]);

  const parsed = parseRunNowPayload(text);
  const fields = runNowFields(info?.payloadSchema);
  const options = triggerOptions({
    triggers,
    nameOf: (event) => infoOf(event)?.displayName ?? "A trigger that is no longer installed",
    detailOf: (trigger) => {
      if (trigger.target) return describeTarget({ target: trigger.target, names: nameOfTarget });
      const summary = summarizeTrigger(trigger);
      return summary && insideSentence(summary);
    },
  });

  const searchSystems = async ({ query }: { query: string }) => {
    const { options: found } = await client.searchTargetOptions.call({
      dimension: "systems",
      query,
      limit: SEARCH_LIMIT,
    });
    return { items: found, hasMore: false };
  };
  const resolveSystems = async (ids: string[]) => {
    const { options: found } = await client.searchTargetOptions.call({ dimension: "systems", ids });
    return resolveLocalResources({ items: found, ids });
  };

  const renderField = (field: RunNowField) => {
    const id = `run-now-${field.path.join("-")}`;
    const payload = parsed.ok ? parsed.payload : {};
    const value = valueAt({ payload, path: field.path });
    const change = (next: unknown) =>
      setText(
        JSON.stringify(setAt({ payload, path: field.path, value: next }), undefined, 2),
      );
    const disabled = !parsed.ok;
    let control: React.ReactElement;
    switch (field.kind) {
      case "system": {
        const shared = {
          id,
          noun: "system",
          disabled,
          search: searchSystems,
          resolveSelected: resolveSystems,
        };
        control = field.many ? (
          <ResourcePicker
            {...shared}
            mode="multiple"
            value={
              Array.isArray(value)
                ? value.filter((entry): entry is string => typeof entry === "string")
                : []
            }
            onValueChange={change}
          />
        ) : (
          <ResourcePicker
            {...shared}
            value={typeof value === "string" && value !== "" ? value : null}
            onValueChange={(next) => change(next ?? "")}
          />
        );
        break;
      }
      case "choice": {
        control = (
          <Select
            value={typeof value === "string" ? value : ""}
            onValueChange={change}
            disabled={disabled}
          >
            <SelectTrigger id={id}>
              <SelectValue placeholder="Choose one" />
            </SelectTrigger>
            <SelectContent>
              {field.options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        );
        break;
      }
      case "yes-no": {
        control = (
          <Toggle
            id={id}
            checked={value === true}
            onCheckedChange={change}
            disabled={disabled}
            ariaLabel={field.label}
          />
        );
        break;
      }
      case "number": {
        control = (
          <Input
            id={id}
            type="number"
            value={typeof value === "number" ? value : ""}
            onChange={(event) =>
              change(event.target.value === "" ? undefined : Number(event.target.value))
            }
            disabled={disabled}
          />
        );
        break;
      }
      case "text": {
        control = (
          <Input
            id={id}
            value={typeof value === "string" ? value : ""}
            onChange={(event) =>
              change(event.target.value === "" && !field.required ? undefined : event.target.value)
            }
            disabled={disabled}
          />
        );
        break;
      }
    }
    return (
      <FormRow
        key={id}
        label={field.label}
        htmlFor={id}
        optional={!field.required && field.kind !== "system"}
        hint={
          field.kind === "system"
            ? "Conditions and steps about \"this run's system\" use it."
            : undefined
        }
      >
        {control}
      </FormRow>
    );
  };

  const [systemField, otherFields] = [
    fields.find((field) => field.kind === "system"),
    fields.filter((field) => field.kind !== "system"),
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" anchor="top">
        <DialogHeader>
          <DialogTitle>Run now</DialogTitle>
          <DialogDescription>
            Starts a real run, as if this had just happened. Its steps do what
            they always do.
          </DialogDescription>
        </DialogHeader>
        {loading ? (
          <LoadingSkeleton kind="form" />
        ) : (
          <div className="space-y-4">
            {triggers.length > 1 && (
              <FormRow label="What happened?" htmlFor="run-now-trigger">
                <Select value={selectedKey} onValueChange={(value) => setTriggerId(value)}>
                  <SelectTrigger id="run-now-trigger">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormRow>
            )}
            {systemField && renderField(systemField)}
            {otherFields.length > 0 && <FormGrid>{otherFields.map((field) => renderField(field))}</FormGrid>}
            {source === "last-run" && (
              <p className="text-xs text-muted-foreground">
                These are the values of the last run this trigger started.
              </p>
            )}
            <Disclosure label="Advanced: write the whole event">
              <FormRow
                label="Event (JSON)"
                htmlFor="run-now-payload"
                hint="Templates read these fields as trigger.payload."
                error={parsed.ok ? undefined : parsed.error}
                className="mt-2"
              >
                <Textarea
                  id="run-now-payload"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  className="min-h-64 font-mono text-xs"
                  spellCheck={false}
                />
              </FormRow>
            </Disclosure>
          </div>
        )}
        <DialogFooter>
          <DialogCancel onClick={() => onOpenChange(false)}>Cancel</DialogCancel>
          <Button
            disabled={!parsed.ok || pending || loading || !selected}
            onClick={() => {
              if (!parsed.ok) return;
              onRun({ triggerId: selected?.id, payload: parsed.payload });
            }}
          >
            <Play className="mr-1 h-4 w-4" aria-hidden />
            Run
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
