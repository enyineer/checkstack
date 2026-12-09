import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { AutomationApi } from "@checkstack/automation-common";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Label,
  LoadingSpinner,
  Textarea,
} from "@checkstack/ui";
import { ExplanationItems } from "./ExplanationItems";
import { parseEventPayloadText } from "./event-check.logic";

const SOURCE_TEXT = {
  provided: "the payload you entered",
  "last-run": "the automation's most recent real event",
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
}> = ({ open, onOpenChange, automationId, runId }) => {
  const client = usePluginClient(AutomationApi);
  const [payloadText, setPayloadText] = React.useState("");
  const [submitted, setSubmitted] = React.useState<
    Record<string, unknown> | undefined
  >();
  const parsed = payloadText.trim() ? parseEventPayloadText({ text: payloadText }) : undefined;

  const result = client.checkEvent.useQuery(
    { automationId, runId, payload: submitted },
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
        {result.isLoading ? (
          <LoadingSpinner />
        ) : result.data ? (
          <div className="space-y-3">
            <p className="text-sm font-medium" data-testid="event-check-headline">
              {result.data.headline}
            </p>
            <p className="text-xs text-muted-foreground">
              Checked {SOURCE_TEXT[result.data.source]}
              {result.data.eventAt
                ? ` from ${new Date(result.data.eventAt).toLocaleString()}`
                : ""}
              .
            </p>
            {result.data.triggers.map((trigger) => (
              <div key={trigger.triggerId} className="space-y-1">
                <p className="text-xs font-semibold">
                  Trigger {trigger.event}: {trigger.matched ? "accepts" : "rejects"} the event
                </p>
                <ExplanationItems items={trigger.items} />
              </div>
            ))}
            {result.data.conditions.length > 0 && (
              <div className="space-y-1">
                <p className="text-xs font-semibold">Conditions</p>
                <ExplanationItems items={result.data.conditions} />
              </div>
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
                variant="outline"
                disabled={!parsed || !parsed.ok}
                onClick={() => parsed?.ok && setSubmitted(parsed.payload)}
              >
                Check this payload
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground italic">
            The check could not be run.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
};
