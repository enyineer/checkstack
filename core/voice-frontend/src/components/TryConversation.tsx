import React from "react";
import { MessagesSquare, RotateCcw, Send } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  ProblemsApi,
  type ProblemSummary,
} from "@checkstack/problems-common";
import {
  VoiceApi,
  type FlowGraph,
  type FlowLanguage,
  type TryConversationOutput,
} from "@checkstack/voice-common";
import {
  Alert,
  AlertDescription,
  Button,
  FormGrid,
  FormRow,
  Input,
  Panel,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Subheading,
} from "@checkstack/ui";
import type { TryConversationInput } from "@checkstack/voice-common";
import { variablesFromProblem } from "../builder.logic";
import { AssistantDetailsView } from "./AssistantDetailsView";
import { problemOption } from "./AssistantPreview";

const RECENT_DAYS = 7;
const HOUR_MS = 3_600_000;
const SAMPLE_ID = "sample";

export const SAMPLE_VARIABLES: Record<string, string> = {
  "problem.title": "The web shop does not respond",
  "problem.severity": "critical",
  "system.name": "Web shop",
  since: "10 minutes",
};

/** What a chosen problem tells a call. */
export type CallSample = Pick<TryConversationInput, "variables" | "facts">;

/**
 * What a turn is told about the chosen problem: what a call would say about it,
 * and its ids, so the assistant reads about it as on a real call.
 */
export function problemInput({
  problem,
}: {
  problem: ProblemSummary | undefined;
}): CallSample {
  if (!problem) return { variables: SAMPLE_VARIABLES };
  return {
    variables: variablesFromProblem({ problem }),
    facts: {
      problem: problem.id,
      ...(problem.systemId ? { system: problem.systemId } : {}),
    },
  };
}

export interface ConversationLine {
  speaker: "you" | "call";
  text: string;
}

export type ConversationTurn = {
  said?: string;
  result: TryConversationOutput;
};

/** The note under a turn that was not simply answered. */
export function turnNote({
  result,
}: {
  result: TryConversationOutput;
}): string | undefined {
  if (result.hungUp)
    return "The assistant ended the call, as asked. The alert stays open unless it was acknowledged.";
  switch (result.handled) {
    case "phrase-match": {
      return `Matched a phrase of "${result.chosen ?? "an answer"}" without the assistant.`;
    }
    case "chose": {
      return `The assistant took this as "${result.chosen ?? "an answer"}".`;
    }
    case "no-answer": {
      return `No answer: ${result.reason ?? "no reason was given"}`;
    }
    case "not-heard": {
      return result.reason;
    }
    default: {
      return undefined;
    }
  }
}

export function TryConversationView({
  steps,
  stepId,
  onStep,
  problems,
  problemId,
  onProblem,
  turns,
  draft,
  onDraft,
  onStart,
  onSay,
  onReset,
  pending,
  blocked,
}: {
  steps: ReadonlyArray<{ id: string; label: string }>;
  stepId: string;
  onStep: (id: string) => void;
  problems: ReadonlyArray<
    Pick<ProblemSummary, "id" | "title" | "severity" | "state">
  >;
  problemId: string;
  onProblem: (id: string) => void;
  turns: readonly ConversationTurn[];
  draft: string;
  onDraft: (text: string) => void;
  onStart: () => void;
  onSay: () => void;
  onReset: () => void;
  pending: boolean;
  blocked: string | undefined;
}): React.ReactElement {
  const ended = turns.at(-1)?.result.ended === true;
  return (
    <Panel
      as="section"
      surface="inset"
      aria-label="Try the conversation"
      className="space-y-3"
    >
      <div>
        <Subheading>Try the conversation</Subheading>
        <p className="mt-1 text-xs text-muted-foreground">
          Type what the person would say and read what the call would answer.
          The assistant runs as you, can only read what you may read, and
          nothing is called or changed. It uses AI tokens like a real call.
        </p>
      </div>
      <FormGrid>
        {steps.length > 1 && (
          <FormRow label="Step" htmlFor="vc-try-step">
            <Select value={stepId} onValueChange={onStep}>
              <SelectTrigger id="vc-try-step">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {steps.map((step) => (
                  <SelectItem key={step.id} value={step.id}>
                    {step.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormRow>
        )}
        <FormRow label="Problem to talk about" htmlFor="vc-try-problem">
          <Select value={problemId} onValueChange={onProblem}>
            <SelectTrigger id="vc-try-problem">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={SAMPLE_ID}>A made-up sample problem</SelectItem>
              {problems.map((problem) => (
                <SelectItem key={problem.id} value={problem.id}>
                  {problemOption({ problem })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormRow>
      </FormGrid>
      {blocked && (
        <p className="text-xs text-muted-foreground">{blocked}</p>
      )}
      {turns.length === 0 ? (
        <Button
          variant="secondary"
          disabled={pending || blocked !== undefined}
          onClick={onStart}
        >
          <MessagesSquare className="mr-1.5 h-4 w-4" aria-hidden />
          {pending ? "Starting..." : "Start conversation"}
        </Button>
      ) : (
        <>
          <ol className="space-y-3" aria-live="polite">
            {turns.map((turn, index) => (
              <li key={index} className="space-y-1.5">
                {turn.said !== undefined && (
                  <Line speaker="You" text={turn.said} />
                )}
                {turn.result.said.map((text, line) => (
                  <Line key={line} speaker="Call" text={text} />
                ))}
                {turnNote({ result: turn.result }) && (
                  <Alert
                    tone={
                      turn.result.handled === "no-answer" ||
                      turn.result.handled === "not-heard"
                        ? "warning"
                        : "info"
                    }
                  >
                    <AlertDescription className="[overflow-wrap:anywhere]">
                      {turnNote({ result: turn.result })}
                    </AlertDescription>
                  </Alert>
                )}
                {turn.result.details && (
                  <AssistantDetailsView details={turn.result.details} />
                )}
              </li>
            ))}
          </ol>
          {ended ? (
            <p className="text-sm text-muted-foreground">
              The call has moved on from this question.
            </p>
          ) : (
            <form
              noValidate
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                onSay();
              }}
            >
              <div className="min-w-48 flex-1">
                <FormRow label="The person says" htmlFor="vc-try-say">
                  <Input
                    id="vc-try-say"
                    value={draft}
                    maxLength={500}
                    placeholder="What else is affected?"
                    onChange={(event) => onDraft(event.target.value)}
                  />
                </FormRow>
              </div>
              <Button type="submit" disabled={pending || draft.trim() === ""}>
                <Send className="mr-1.5 h-4 w-4" aria-hidden />
                {pending ? "Answering..." : "Say"}
              </Button>
            </form>
          )}
          <Button variant="ghost" disabled={pending} onClick={onReset}>
            <RotateCcw className="mr-1.5 h-4 w-4" aria-hidden />
            Start again
          </Button>
        </>
      )}
    </Panel>
  );
}

function Line({
  speaker,
  text,
}: {
  speaker: "You" | "Call";
  text: string;
}): React.ReactElement {
  return (
    <p className="rounded-md border border-border bg-card p-2 text-sm [overflow-wrap:anywhere]">
      <span className="mr-1.5 font-medium">{speaker}:</span>
      {text}
    </p>
  );
}

/** The listen steps of a flow that hold a conversation. */
export function assistantSteps({
  graph,
  language,
}: {
  graph: FlowGraph;
  language: FlowLanguage;
}): Array<{ id: string; label: string }> {
  return graph.nodes.flatMap((node) => {
    // Only a listening step has a mode, so no step type is named here.
    if (!("mode" in node) || node.mode !== "assistant") return [];
    const prompt = node.prompt;
    const text =
      typeof prompt === "object" && prompt !== null
        ? ((prompt as Record<string, string>)[language] ??
          (prompt as Record<string, string>).en)
        : undefined;
    return [{ id: node.id, label: text?.slice(0, 60) || "Question" }];
  });
}

/**
 * The conversation of a flow's assistant step, without a phone call. Shown only
 * when the flow has such a step and the caller may operate flows.
 */
export function TryConversation({
  graph,
  language,
  blocked,
  onSample,
}: {
  graph: FlowGraph;
  language: FlowLanguage;
  blocked: string | undefined;
  /** Told which real problem is chosen (undefined: the made-up one). */
  onSample?: (sample: CallSample | undefined) => void;
}): React.ReactElement | null {
  const voice = usePluginClient(VoiceApi);
  const problemsClient = usePluginClient(ProblemsApi);
  const steps = assistantSteps({ graph, language });
  const [chosenStep, setChosenStep] = React.useState<string>();
  const [problemId, setProblemId] = React.useState(SAMPLE_ID);
  const [turns, setTurns] = React.useState<ConversationTurn[]>([]);
  const [draft, setDraft] = React.useState("");
  const stepId =
    steps.find((step) => step.id === chosenStep)?.id ?? steps[0]?.id;

  const turn = voice.tryConversation.useGatedMutation({
    toast: { fail: "Could not try the conversation" },
  });
  // Rounded to the hour, so the query key (and the request) is stable.
  const since = React.useMemo(
    () =>
      new Date(
        Math.floor((Date.now() - RECENT_DAYS * 24 * HOUR_MS) / HOUR_MS) *
          HOUR_MS,
      ),
    [],
  );
  const list = problemsClient.listProblems.useGatedQuery(
    { states: ["open", "recovering", "flapping", "closed"], since, limit: 20 },
    { enabled: turn.allowed && stepId !== undefined },
  );
  const problems = list.state === "ready" ? list.data.problems : [];

  // A conversation belongs to the flow it was started with.
  const flowKey = JSON.stringify([graph, language, stepId, problemId]);
  const current = React.useRef(flowKey);
  current.current = flowKey;
  React.useEffect(() => setTurns([]), [flowKey]);

  const shown = turn.allowed && stepId !== undefined;
  const chosen = problems.find((candidate) => candidate.id === problemId);
  const sample = shown && chosen ? problemInput({ problem: chosen }) : undefined;
  const sampleKey = JSON.stringify(sample ?? null);
  const latestSample = React.useRef(sample);
  latestSample.current = sample;
  React.useEffect(
    () => onSample?.(latestSample.current),
    [sampleKey, onSample],
  );

  if (!turn.allowed || stepId === undefined) return null;

  const send = (transcript?: string) => {
    const problem = problems.find((candidate) => candidate.id === problemId);
    const startedWith = flowKey;
    turn.mutate(
      {
        graph,
        language,
        stepId,
        ...problemInput({ problem }),
        transcript,
        state: turns.at(-1)?.result.state,
      },
      {
        onSuccess: (result) => {
          // The flow changed while this was answered: the answer is stale.
          if (current.current !== startedWith) return;
          setTurns((before) => [...before, { said: transcript, result }]);
          setDraft("");
        },
      },
    );
  };

  return (
    <TryConversationView
      steps={steps}
      stepId={stepId}
      onStep={setChosenStep}
      problems={problems}
      problemId={problemId}
      onProblem={setProblemId}
      turns={turns}
      draft={draft}
      onDraft={setDraft}
      onStart={() => send()}
      onSay={() => draft.trim() !== "" && send(draft.trim())}
      onReset={() => {
        setTurns([]);
        setDraft("");
      }}
      pending={turn.isPending}
      blocked={blocked}
    />
  );
}
