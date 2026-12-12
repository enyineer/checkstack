import React from "react";
import { HelpLabel } from "../editor/HelpLabel";
import { Play } from "lucide-react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AutomationApi, type Trigger } from "@checkstack/automation-common";
import { initialRunNowPayload, parseRunNowPayload } from "../pages/run-now.logic";

export interface RunNowDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  automationId: string;
  /** The automation's triggers (from the committed definition). */
  triggers: ReadonlyArray<Trigger>;
  pending: boolean;
  onRun: (input: { triggerId: string | undefined; payload: Record<string, unknown> }) => void;
}

/**
 * "Run now" for event-driven automations: choose which trigger to simulate
 * and edit the event payload, pre-filled from that trigger's most recent run
 * (a real example) or, if it never fired, a skeleton from its payload schema.
 * Before, Run now always sent an empty payload, so every `choose` branch and
 * template saw nothing and the run did nothing.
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
  // Prefill only: a denied or failed read falls back to the schema skeleton
  // (or the raw trigger id as its name).
  const triggerInfosRead = client.listTriggers.useGatedQuery({}, { enabled: open });
  const recentRunsRead = client.listRuns.useGatedQuery(
    { automationId, limit: 50, offset: 0 },
    { enabled: open },
  );
  const triggerInfos = readyData(triggerInfosRead);
  const recentRuns = readyData(recentRunsRead);
  const examplesLoading =
    triggerInfosRead.state === "loading" || recentRunsRead.state === "loading";

  const [triggerId, setTriggerId] = React.useState<string | undefined>();
  const [payloadText, setPayloadText] = React.useState("{}");
  const [source, setSource] = React.useState<"last-run" | "schema">("schema");

  const selected = triggers.find((t) => (t.id ?? t.event) === triggerId) ?? triggers[0];
  const selectedKey = selected ? (selected.id ?? selected.event) : undefined;
  const info = triggerInfos?.items.find((t) => t.qualifiedId === selected?.event);

  // (Re)seed the payload whenever the dialog opens or the trigger changes,
  // once the example data is available.
  const seededFor = React.useRef<string | undefined>(undefined);
  React.useEffect(() => {
    if (!open) {
      seededFor.current = undefined;
      return;
    }
    if (!selectedKey || examplesLoading) return;
    if (seededFor.current === selectedKey) return;
    seededFor.current = selectedKey;
    const initial = initialRunNowPayload({
      triggerId: selectedKey,
      recentRuns: recentRuns?.items ?? [],
      payloadSchema: info?.payloadSchema,
    });
    setPayloadText(JSON.stringify(initial.payload, undefined, 2));
    setSource(initial.source);
  }, [open, selectedKey, examplesLoading, recentRuns, info]);

  const parsed = parseRunNowPayload(payloadText);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Run now</DialogTitle>
          <DialogDescription>
            Start a run as if the trigger fired with this event. Edit the
            payload to try different cases.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {triggers.length > 1 && (
            <div className="space-y-1">
              <Label htmlFor="run-now-trigger">Trigger</Label>
              <Select value={selectedKey} onValueChange={(value) => setTriggerId(value)}>
                <SelectTrigger id="run-now-trigger">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {triggers.map((t) => {
                    const key = t.id ?? t.event;
                    const name =
                      triggerInfos?.items.find((i) => i.qualifiedId === t.event)?.displayName ??
                      t.event;
                    return (
                      <SelectItem key={key} value={key}>
                        {name} (id: {key})
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1">
            <HelpLabel helpId="test.runNow" htmlFor="run-now-payload" className="text-sm" subject="Run now">
              Event payload (JSON)
            </HelpLabel>
            <p className="text-xs text-muted-foreground">
              {source === "last-run"
                ? "Pre-filled from this trigger's most recent run."
                : "Pre-filled with this trigger's fields - fill in the values."}
            </p>
            <Textarea
              id="run-now-payload"
              value={payloadText}
              onChange={(event) => setPayloadText(event.target.value)}
              className="min-h-64 font-mono text-xs"
              spellCheck={false}
            />
            {!parsed.ok && <p className="text-xs text-destructive">{parsed.error}</p>}
          </div>
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!parsed.ok || pending || !selected}
            onClick={() => {
              if (!parsed.ok) return;
              onRun({ triggerId: selected?.id, payload: parsed.payload });
            }}
          >
            <Play className="mr-1 h-4 w-4" />
            Run
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
