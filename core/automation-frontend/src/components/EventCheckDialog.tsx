import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { countLabel } from "@checkstack/common";
import { AutomationApi, type Trigger } from "@checkstack/automation-common";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Label,
  LoadingSpinner,
  QueryErrorState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  formatDateTime,
} from "@checkstack/ui";
import { ExplanationItems } from "./ExplanationItems";
import { OutcomeCheckView } from "./OutcomeCheckView";
import {
  checkEventInput,
  memberCheckTriggers,
  parseEventPayloadText,
  type EventCheckSubject,
  type MemberCheckTrigger,
} from "./event-check.logic";

const SOURCE_TEXT = {
  provided: "the payload you entered",
  "last-run": "the automation's most recent real event",
  member: "the event the outcome would see for the system you picked",
  run: "the event of this run",
  sample: "an example built from the trigger's schema (the automation never ran)",
} as const;

/**
 * "Why did / would this not fire?": checks an event (a run's own payload, the
 * last real event, or an edited payload) against every trigger and condition
 * and shows which gate accepts or rejects it, with the actual values.
 */
export const EventCheckDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  automationId: string;
  /** Start from this run's event instead of the last one. */
  runId?: string;
  /** The automation's triggers; outcome triggers offer "Check as a member". */
  triggers?: readonly Trigger[];
}> = ({ open, onOpenChange, automationId, runId, triggers = [] }) => {
  const client = usePluginClient(AutomationApi);
  const [payloadText, setPayloadText] = React.useState("");
  const [subject, setSubject] = React.useState<EventCheckSubject>({ kind: "default" });
  const parsed = payloadText.trim() ? parseEventPayloadText({ text: payloadText }) : undefined;
  const memberTriggers = React.useMemo(() => memberCheckTriggers(triggers), [triggers]);

  const result = client.checkEvent.useGatedQuery(
    checkEventInput({ automationId, runId, subject }),
    { enabled: open, gcTime: 0 },
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Check an event against this automation</DialogTitle>
          <DialogDescription>
            Nothing runs. Edit the payload to try another event.
          </DialogDescription>
        </DialogHeader>
        {result.state === "loading" ? (
          <LoadingSpinner />
        ) : result.state === "error" ? (
          <QueryErrorState
            error={result.error}
            onRetry={() => void result.refetch()}
          />
        ) : result.state === "ready" ? (
          <div className="space-y-3">
            <p className="text-sm font-medium" data-testid="event-check-headline">
              {result.data.headline}
            </p>
            <p className="text-xs text-muted-foreground">
              Checked{" "}
              {subject.kind === "member" ? SOURCE_TEXT.member : SOURCE_TEXT[result.data.source]}
              {result.data.eventAt
                ? ` from ${formatDateTime(result.data.eventAt)}`
                : ""}
              .
            </p>
            {result.data.triggers.map((trigger) => (
              <div key={trigger.triggerId} className="space-y-1">
                <p className="text-xs font-semibold">
                  Trigger {trigger.event}: {trigger.matched ? "accepts" : "rejects"} the event
                </p>
                {trigger.outcome && <OutcomeCheckView check={trigger.outcome} />}
                <ExplanationItems items={trigger.items} />
              </div>
            ))}
            {result.data.conditions.length > 0 && (
              <div className="space-y-1">
                <p className="text-xs font-semibold">Conditions</p>
                <ExplanationItems items={result.data.conditions} />
              </div>
            )}
            {memberTriggers.length > 0 && (
              <MemberCheckPicker
                triggers={memberTriggers}
                onCheck={(next) => setSubject({ kind: "member", ...next })}
              />
            )}
            <div className="space-y-1">
              <Label htmlFor="event-check-payload" className="text-xs">
                Try another payload (JSON)
              </Label>
              <Textarea
                id="event-check-payload"
                value={payloadText}
                onChange={(event) => setPayloadText(event.target.value)}
                placeholder='e.g. {"severity": "high"}'
                className="min-h-24 font-mono text-xs"
                spellCheck={false}
              />
              {parsed && !parsed.ok && (
                <p className="text-xs text-destructive">{parsed.error}</p>
              )}
              <Button
                size="sm"
                variant="secondary"
                disabled={!parsed || !parsed.ok}
                onClick={() => parsed?.ok && setSubject({ kind: "payload", payload: parsed.payload })}
              >
                Check this payload
              </Button>
            </div>
          </div>
        ) : result.state === "denied" ? (
          <p className="text-sm text-muted-foreground italic">
            You are not allowed to check events for this automation.
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};

/**
 * "Check as a member": pick an outcome trigger and one of the systems its
 * target matches (from `previewTarget`, readable systems only); the backend
 * builds the event from that system's current state and last change.
 */
const MemberCheckPicker: React.FC<{
  triggers: readonly MemberCheckTrigger[];
  onCheck: (input: { triggerId: string; systemId: string }) => void;
}> = ({ triggers, onCheck }) => {
  const client = usePluginClient(AutomationApi);
  const [triggerId, setTriggerId] = React.useState(triggers[0]?.triggerId ?? "");
  const [systemId, setSystemId] = React.useState("");
  const trigger = triggers.find((t) => t.triggerId === triggerId) ?? triggers[0];
  const preview = client.previewTarget.useGatedQuery(
    { target: trigger?.target ?? {}, outcomeId: trigger?.event },
    { enabled: trigger !== undefined },
  );
  // Picker options: a denied or failed preview offers no systems (and says so).
  const previewData = preview.state === "ready" ? preview.data : undefined;
  const systems = previewData?.systems ?? [];
  const systemSelectId = React.useId();
  if (!trigger) return null;
  return (
    <div className="space-y-2 rounded border border-border bg-card p-2">
      <p className="text-xs font-semibold">Check as a member</p>
      <p className="text-xs text-muted-foreground">
        Builds the event the outcome would see for one targeted system, from
        its current state and its last change.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        {triggers.length > 1 && (
          <div className="space-y-1">
            <Label className="text-xs">Trigger</Label>
            <Select
              value={trigger.triggerId}
              onValueChange={(next) => {
                setTriggerId(next);
                setSystemId("");
              }}
            >
              <SelectTrigger className="h-8 w-48 text-xs" aria-label="Trigger">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {triggers.map((t) => (
                  <SelectItem key={t.triggerId} value={t.triggerId}>
                    {t.triggerId}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="space-y-1">
          <Label htmlFor={systemSelectId} className="text-xs">
            System
          </Label>
          <Select value={systemId} onValueChange={setSystemId} disabled={systems.length === 0}>
            <SelectTrigger id={systemSelectId} className="h-8 w-56 text-xs">
              <SelectValue
                placeholder={
                  preview.state === "loading"
                    ? "Loading systems..."
                    : preview.state === "error" || preview.state === "denied"
                      ? "Systems could not be loaded"
                      : systems.length === 0
                        ? "No systems in the target"
                        : "Pick a system"
                }
              />
            </SelectTrigger>
            <SelectContent>
              {systems.map((system) => (
                <SelectItem key={system.id} value={system.id}>
                  {system.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={!systemId}
          onClick={() => onCheck({ triggerId: trigger.triggerId, systemId })}
        >
          Check as this system
        </Button>
      </div>
      {previewData?.truncated && (
        <p className="text-xs text-muted-foreground">
          Showing the first {systems.length} of {countLabel({ count: previewData.systemCount, singular: "system" })}.
        </p>
      )}
    </div>
  );
};
