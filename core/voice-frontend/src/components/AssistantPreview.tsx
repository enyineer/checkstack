import React from "react";
import { Sparkles } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  ProblemsApi,
  problemSeverityLabel,
  problemStateLabel,
  type ProblemSummary,
} from "@checkstack/problems-common";
import {
  VoiceApi,
  type AssistantDetails,
  type FlowLanguage,
} from "@checkstack/voice-common";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Label,
  LoadingSpinner,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Panel,
  Subheading,
} from "@checkstack/ui";
import { variablesFromProblem } from "../builder.logic";
import { AssistantDetailsView } from "./AssistantDetailsView";

const RECENT_DAYS = 7;
const HOUR_MS = 3_600_000;

export interface PreviewResult {
  text: string;
  usedFallback: boolean;
  reason?: string;
  details?: AssistantDetails;
}

/** The sample problems a preview offers: id, title and severity. */
export function problemOption({
  problem,
}: {
  problem: Pick<ProblemSummary, "title" | "severity" | "state">;
}): string {
  return `${problem.title} (${problemSeverityLabel({ severity: problem.severity })}, ${problemStateLabel({ state: problem.state }).toLowerCase()})`;
}

/** What the preview shows: the sample problem picker, the button and the composed text. */
export function AssistantPreviewView({
  problems,
  loading,
  selectedId,
  onSelect,
  onPreview,
  pending,
  result,
  ready,
  notReadyReason,
}: {
  problems: ReadonlyArray<
    Pick<ProblemSummary, "id" | "title" | "severity" | "state">
  >;
  loading: boolean;
  selectedId: string | undefined;
  onSelect: (id: string) => void;
  onPreview: () => void;
  pending: boolean;
  result: PreviewResult | undefined;
  /** The step has its instruction and fallback: nothing to preview otherwise. */
  ready: boolean;
  notReadyReason: string | undefined;
}): React.ReactElement {
  return (
    <Panel
      as="section"
      surface="inset"
      aria-label="Preview with a recent problem"
      className="space-y-3"
    >
      <div>
        <Subheading>Preview with a recent problem</Subheading>
        <p className="mt-1 text-xs text-muted-foreground">
          Runs the assistant now, as you, on a real problem. It can only read
          what you may read, and nothing is called or changed.
        </p>
      </div>
      {loading ? (
        <LoadingSpinner />
      ) : problems.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          There are no recent problems you can read to preview with. Open and
          recently closed problems from the last {RECENT_DAYS} days show up
          here.
        </p>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <div className="grid min-w-64 flex-1 gap-1">
            <Label id="vc-preview-problem-label">Problem</Label>
            <Select value={selectedId ?? null} onValueChange={onSelect}>
              <SelectTrigger aria-labelledby="vc-preview-problem-label">
                <SelectValue placeholder="Choose a problem" />
              </SelectTrigger>
              <SelectContent>
                {problems.map((problem) => (
                  <SelectItem key={problem.id} value={problem.id}>
                    {problemOption({ problem })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            variant="secondary"
            disabled={selectedId === undefined || pending || !ready}
            onClick={onPreview}
          >
            <Sparkles className="mr-1.5 h-4 w-4" aria-hidden />
            {pending ? "Writing..." : "Preview text"}
          </Button>
        </div>
      )}
      {!ready && notReadyReason && (
        <p className="text-xs text-muted-foreground">{notReadyReason}</p>
      )}
      {result && (
        <div className="space-y-2" aria-live="polite">
          <div className="flex items-center gap-2">
            <Badge variant={result.usedFallback ? "outline" : "default"}>
              {result.usedFallback ? "Fallback text" : "Assistant text"}
            </Badge>
            {result.usedFallback && (
              <span className="text-xs text-muted-foreground">
                This is what a call would say now.
              </span>
            )}
          </div>
          <blockquote className="rounded-md border border-border bg-card p-3 text-sm">
            {result.text}
          </blockquote>
          {result.usedFallback && result.reason && (
            <Alert tone="warning">
              <AlertDescription>{result.reason}</AlertDescription>
            </Alert>
          )}
          {result.details && (
            <AssistantDetailsView details={result.details} />
          )}
        </div>
      )}
    </Panel>
  );
}

/**
 * "Preview with a recent problem" of an assistant-written say step. Gated by
 * the permission to operate call flows (the preview procedure's own gate), and
 * the problems offered are the ones the caller may read: the list is the
 * problems plugin's, which filters per kind and per team.
 */
export function AssistantPreview({
  instruction,
  fallback,
  maxWords,
  budgetSeconds,
  language,
}: {
  /** The flow's language: the assistant writes in it, as on a call. */
  language: FlowLanguage;
  instruction: string;
  fallback: string;
  maxWords: number;
  /** The step's time budget: the preview holds the assistant to it, as a real call does. */
  budgetSeconds: number;
}): React.ReactElement | null {
  const voice = usePluginClient(VoiceApi);
  const problemsClient = usePluginClient(ProblemsApi);
  const [selectedId, setSelectedId] = React.useState<string>();
  const [result, setResult] = React.useState<PreviewResult>();

  const preview = voice.previewAssistantText.useGatedMutation({
    toast: { fail: "Could not preview the text" },
    onSuccess: (data) => setResult(data),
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
    { enabled: preview.allowed },
  );
  const problems = React.useMemo(
    () => (list.state === "ready" ? list.data.problems : []),
    [list],
  );

  // A changed instruction makes the shown text stale.
  React.useEffect(
    () => setResult(undefined),
    [instruction, fallback, maxWords, budgetSeconds, language],
  );

  if (!preview.allowed) return null;
  const hasText = instruction.trim() !== "" && fallback.trim() !== "";
  return (
    <AssistantPreviewView
      problems={problems}
      loading={list.state === "loading"}
      selectedId={selectedId ?? problems[0]?.id}
      onSelect={(id) => {
        setSelectedId(id);
        setResult(undefined);
      }}
      pending={preview.isPending}
      result={result}
      ready={hasText}
      notReadyReason={
        hasText
          ? undefined
          : "Write the instruction and the fallback text first."
      }
      onPreview={() => {
        const problem = problems.find(
          (candidate) => candidate.id === (selectedId ?? problems[0]?.id),
        );
        if (!problem) return;
        preview.mutate({
          instruction,
          fallback,
          maxWords,
          budgetSeconds,
          language,
          variables: variablesFromProblem({ problem }),
        });
      }}
    />
  );
}
