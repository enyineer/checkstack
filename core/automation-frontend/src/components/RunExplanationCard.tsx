import React from "react";
import { Sparkles } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { useOpenAssistant } from "@checkstack/ai-frontend";
import {
  AutomationApi,
  type RunExplanation,
} from "@checkstack/automation-common";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  LoadingSpinner,
  QueryErrorState,
} from "@checkstack/ui";
import { ExplanationItems } from "./ExplanationItems";
import { EventCheckDialog } from "./EventCheckDialog";
import { buildExplainRunRequest } from "../pages/explain-run-request";

/**
 * "What happened" panel of the run page: the plain-language explanation of the
 * run (`explainRun`), a button that hands the run to the assistant, and a way
 * to re-check the run's event against the triggers.
 */
export const RunExplanationCard: React.FC<{
  automationId: string;
  runId: string;
  /** The run's status; a live run's explanation is polled. */
  runStatus: string;
}> = ({ automationId, runId, runStatus }) => {
  const client = usePluginClient(AutomationApi);
  const openAssistant = useOpenAssistant();
  const [checkOpen, setCheckOpen] = React.useState(false);
  // A live run changes under us: keep the explanation fresh until it ends.
  const live = runStatus === "running" || runStatus === "waiting" || runStatus === "pending";
  const query = client.explainRun.useGatedQuery(
    { automationId, runId },
    { gcTime: 0, refetchInterval: live ? 2000 : false },
  );

  const explanation: RunExplanation | undefined =
    query.state === "ready" ? query.data : undefined;
  // A caller who may not read the explanation gets no panel at all.
  if (query.state === "denied") return null;
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b">
        <CardTitle className="text-base">What happened</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => setCheckOpen(true)}>
            Check the event again
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={!explanation}
            onClick={() =>
              explanation &&
              openAssistant(
                buildExplainRunRequest({ automationId, runId, explanation }),
              )
            }
          >
            <Sparkles className="mr-1 h-4 w-4" />
            Ask the assistant
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 p-3">
        {query.state === "loading" ? (
          <LoadingSpinner />
        ) : query.state === "error" ? (
          <QueryErrorState
            error={query.error}
            resource="the explanation"
            onRetry={() => void query.refetch()}
          />
        ) : explanation ? (
          <>
            <p className="text-lg font-semibold" data-testid="explanation-headline">
              {explanation.headline}
            </p>
            <ExplanationItems items={explanation.items} />
          </>
        ) : (
          <p className="text-sm text-muted-foreground italic">
            There is no explanation for this run.
          </p>
        )}
      </CardContent>
      <EventCheckDialog
        open={checkOpen}
        onOpenChange={setCheckOpen}
        automationId={automationId}
        runId={runId}
      />
    </Card>
  );
};
