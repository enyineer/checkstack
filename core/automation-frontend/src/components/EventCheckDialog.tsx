import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { countLabel, loadErrorText } from "@checkstack/common";
import { AutomationApi, type Trigger } from "@checkstack/automation-common";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  LoadingSpinner,
  QueryErrorState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  formatDateTime,
  DefinitionName,
  Disclosure,
  FormGrid,
  FormRow,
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
  provided: "the event you wrote",
  "last-run": "the last event that started this automation",
  member: "the event the system you picked would cause",
  run: "the event of this run",
  sample: "a made-up event, because this automation never ran",
} as const;

/**
 * "Why did this not start?": checks an event (that of a run, the last real
 * one, or one written by hand) against every trigger and condition and says
 * which of them it meets, with the values it had.
 */
export const EventCheckDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  automationId: string;
  /** Start from this run's event instead of the last one. */
  runId?: string;
  /** The automation's triggers; those that name their systems can be checked for one of them. */
  triggers?: readonly Trigger[];
}> = ({ open, onOpenChange, automationId, runId, triggers = [] }) => {
  const client = usePluginClient(AutomationApi);
  const [payloadText, setPayloadText] = React.useState("");
  const [subject, setSubject] = React.useState<EventCheckSubject>({ kind: "default" });
  const parsed = payloadText.trim() ? parseEventPayloadText({ text: payloadText }) : undefined;
  // "Check this payload" with nothing entered says so instead of being dead.
  const [emptyPayload, setEmptyPayload] = React.useState(false);
  const payloadError = emptyPayload
    ? "Write the event first."
    : parsed && !parsed.ok
      ? parsed.error
      : undefined;
  const checkPayload = () => {
    if (!parsed) {
      setEmptyPayload(true);
      return;
    }
    if (parsed.ok) setSubject({ kind: "payload", payload: parsed.payload });
  };
  const memberTriggers = React.useMemo(() => memberCheckTriggers(triggers), [triggers]);

  const result = client.checkEvent.useGatedQuery(
    checkEventInput({ automationId, runId, subject }),
    { enabled: open, gcTime: 0 },
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Top-anchored: the result loads after opening and changes with every
          check. */}
      <DialogContent size="lg" anchor="top">
        <DialogHeader>
          <DialogTitle>Check an event</DialogTitle>
          <DialogDescription>
            Shows whether an event would start this automation, and why.
            Nothing runs.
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
                  <DefinitionName namespace="automationTrigger" id={trigger.event} />:{" "}
                  {trigger.matched ? "matches" : "does not match"}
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
            <Disclosure label="Advanced: check an event you write yourself">
              <div className="mt-2 space-y-2">
                <FormRow
                  label="Event (JSON)"
                  htmlFor="event-check-payload"
                  hint="Ctrl or Cmd + Enter checks it."
                  error={payloadError}
                  size="sm"
                >
                  <Textarea
                    id="event-check-payload"
                    value={payloadText}
                    onChange={(event) => {
                      setPayloadText(event.target.value);
                      setEmptyPayload(false);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                        event.preventDefault();
                        checkPayload();
                      }
                    }}
                    placeholder='{"severity": "high"}'
                    className="min-h-24 font-mono text-xs"
                    spellCheck={false}
                  />
                </FormRow>
                <Button size="sm" variant="secondary" onClick={checkPayload}>
                  Check this event
                </Button>
              </div>
            </Disclosure>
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
 * "Check one system": pick a trigger and one of the systems it covers (from
 * `previewTarget`, readable systems only); the backend builds the event from
 * that system's current state and last change.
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
  const triggerSelectId = React.useId();
  if (!trigger) return null;
  return (
    <div className="space-y-2 rounded border border-border bg-card p-2">
      <p className="text-xs font-semibold">Check one system</p>
      <p className="text-xs text-muted-foreground">
        Uses the state the system has now and its last change.
      </p>
      <FormGrid columns={triggers.length > 1 ? 2 : 1}>
        {triggers.length > 1 && (
          <FormRow label="Trigger" htmlFor={triggerSelectId} size="sm">
            <Select
              value={trigger.triggerId}
              onValueChange={(next) => {
                setTriggerId(next);
                setSystemId("");
              }}
            >
              <SelectTrigger id={triggerSelectId} className="text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {triggers.map((t) => (
                  <SelectItem key={t.triggerId} value={t.triggerId}>
                    <DefinitionName namespace="automationTrigger" id={t.event} />
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormRow>
        )}
        <FormRow label="System" htmlFor={systemSelectId} size="sm">
          <Select value={systemId} onValueChange={setSystemId} disabled={systems.length === 0}>
            <SelectTrigger id={systemSelectId} className="text-xs">
              <SelectValue
                placeholder={
                  preview.state === "loading"
                    ? "Loading systems..."
                    : preview.state === "error" || preview.state === "denied"
                      ? loadErrorText({ thing: "the systems" })
                      : systems.length === 0
                        ? "The trigger covers no system"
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
        </FormRow>
      </FormGrid>
      <Button
        size="sm"
        variant="secondary"
        disabled={!systemId}
        onClick={() => onCheck({ triggerId: trigger.triggerId, systemId })}
      >
        Check this system
      </Button>
      {previewData?.truncated && (
        <p className="text-xs text-muted-foreground">
          Showing the first {systems.length} of {countLabel({ count: previewData.systemCount, singular: "system" })}.
        </p>
      )}
    </div>
  );
};
