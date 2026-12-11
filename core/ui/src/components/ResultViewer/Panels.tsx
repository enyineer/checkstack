import React, { useState } from "react";
import type {
  ResultEnvelope,
  ResultRuleOutcome,
  ResultStage,
  ResultTimings,
  ResultVerdict,
} from "@checkstack/common";
import { OPERATOR_PHRASES } from "@checkstack/common";
import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Copy,
  MinusCircle,
  RotateCw,
  XCircle,
} from "lucide-react";
import { cn } from "../../utils";
import { Button } from "../Button";
import {
  formatExpectedValue,
  orderRuleBlocks,
  ruleCounts,
  ruleDomId,
  typeWord,
  VERDICT_LABELS,
  verdictSentence,
} from "./highlights.logic";
import { formatDuration } from "./format.logic";
import type { ResultDiff } from "./diff.logic";
import { copyText } from "./SectionViews";

const VERDICT_STYLE: Record<ResultVerdict, string> = {
  passed: "border-status-up text-status-up-text",
  degraded: "border-status-degraded text-status-degraded-text",
  failed: "border-status-down text-status-down-text",
  transportFailure: "border-status-down text-status-down-text",
  error: "border-status-down text-status-down-text",
};

function VerdictIcon({ verdict, className }: { verdict: ResultVerdict; className?: string }) {
  const props = { className: cn("size-4 shrink-0", className), "aria-hidden": true } as const;
  if (verdict === "passed") return <CheckCircle2 {...props} />;
  if (verdict === "degraded") return <AlertTriangle {...props} />;
  return <XCircle {...props} />;
}

function VerdictPill({ verdict }: { verdict: ResultVerdict }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded border bg-card px-2 py-0.5 text-xs font-medium",
        VERDICT_STYLE[verdict],
      )}
    >
      <VerdictIcon verdict={verdict} />
      {VERDICT_LABELS[verdict]}
    </span>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center rounded border border-border bg-surface-inset px-1.5 py-0.5 text-xs text-muted-foreground">
      {children}
    </span>
  );
}

export function VerdictHeader({
  result,
  onRunAgain,
  running,
  sticky,
}: {
  result: ResultEnvelope;
  onRunAgain?: () => void;
  running?: boolean;
  sticky: boolean;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div
      className={cn(
        "z-10 flex flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-2",
        sticky && "sticky top-0",
      )}
    >
      <VerdictPill verdict={result.verdict} />
      {/* A 12rem basis makes the header WRAP the summary onto its own line in a
          narrow panel (Test panel, step test) instead of squeezing it to "S…". */}
      <span
        className="min-w-0 grow basis-48 truncate text-sm text-foreground"
        title={result.summary}
        data-testid="result-summary"
      >
        {result.summary}
      </span>
      {result.durationMs !== undefined && (
        <span className="font-mono text-xs text-muted-foreground">
          {formatDuration(result.durationMs)}
        </span>
      )}
      {result.location && <Chip>{result.location.label}</Chip>}
      {result.environment && <Chip>{result.environment.label}</Chip>}
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          void copyText(JSON.stringify(result, null, 2)).then(() => setCopied(true));
        }}
      >
        <Copy className="size-3.5" aria-hidden />
        {copied ? "Copied" : "Copy JSON"}
      </Button>
      {onRunAgain && (
        <Button size="sm" variant="secondary" onClick={onRunAgain} disabled={running}>
          <RotateCw className="size-3.5" aria-hidden />
          {running ? "Running…" : "Run again"}
        </Button>
      )}
    </div>
  );
}

const STEP_STYLE: Record<ResultStage["steps"][number]["status"], string> = {
  ok: "border-status-up text-status-up-text",
  failed: "border-status-down text-status-down-text",
  notReached: "border-dashed border-border text-muted-foreground",
  skipped: "border-border text-muted-foreground",
};

const STEP_TEXT: Record<ResultStage["steps"][number]["status"], string> = {
  ok: "ok",
  failed: "failed",
  notReached: "not reached",
  skipped: "skipped",
};

/** DNS > Connect > TLS > Request > Response, with the failing step and raw error. */
export function StageStepper({ stage }: { stage: ResultStage }) {
  return (
    <div className="flex flex-col gap-2">
      <ol aria-label="Transport stages" className="flex flex-wrap items-center gap-1">
        {stage.steps.map((step, index) => (
          <li key={step.id} className="flex items-center gap-1">
            {index > 0 && (
              <span className="text-muted-foreground" aria-hidden>
                ›
              </span>
            )}
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded border bg-card px-2 py-0.5 text-xs",
                STEP_STYLE[step.status],
              )}
            >
              {step.status === "ok" && <CheckCircle2 className="size-3" aria-hidden />}
              {step.status === "failed" && <XCircle className="size-3" aria-hidden />}
              {step.status === "notReached" && <CircleDashed className="size-3" aria-hidden />}
              {step.status === "skipped" && <MinusCircle className="size-3" aria-hidden />}
              {step.label}
              <span className="sr-only">: {STEP_TEXT[step.status]}</span>
              {step.durationMs !== undefined && (
                <span className="font-mono text-muted-foreground">
                  {formatDuration(step.durationMs)}
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
      {stage.rawError && <ErrorBlock text={stage.rawError} />}
    </div>
  );
}

function ErrorBlock({ text }: { text: string }) {
  return (
    <div className="flex items-start gap-2 rounded border border-status-down bg-card p-2">
      <pre className="min-w-0 flex-1 whitespace-pre-wrap break-all font-mono text-xs text-status-down-text">
        {text}
      </pre>
      <Button size="sm" variant="ghost" onClick={() => void copyText(text)} aria-label="Copy error">
        <Copy className="size-3.5" aria-hidden />
      </Button>
    </div>
  );
}

const STATE_STYLE: Record<ResultRuleOutcome["state"], string> = {
  fail: "text-status-down-text",
  error: "text-status-degraded-text",
  pass: "text-status-up-text",
  skipped: "text-muted-foreground",
};

const STATE_LABEL: Record<ResultRuleOutcome["state"], string> = {
  fail: "Failed",
  error: "Error",
  pass: "Passed",
  skipped: "Skipped",
};

const MODE_LABEL = { all: "All of", any: "Any of", none: "None of" } as const;

function ruleSubject(rule: ResultRuleOutcome): string {
  return rule.label ?? rule.jsonPath ?? rule.field;
}

function RuleRow({
  rule,
  viewerId,
  decided,
  onJump,
}: {
  rule: ResultRuleOutcome;
  viewerId: string;
  decided: boolean;
  onJump?: (rule: ResultRuleOutcome) => void;
}) {
  const phrase = OPERATOR_PHRASES[rule.operator] ?? rule.operator;
  const expected = formatExpectedValue(rule.value);
  const jumpable = rule.location !== undefined && onJump !== undefined;
  const sentence = `${ruleSubject(rule)} should ${phrase}${expected ? ` ${expected}` : ""}`;
  return (
    <li
      id={ruleDomId({ viewerId, ruleId: rule.ruleId })}
      className={cn(
        "flex flex-col gap-0.5 rounded border px-2 py-1.5",
        rule.state === "pass" || rule.state === "skipped"
          ? "border-border bg-card"
          : "border-status-down bg-card",
      )}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={cn("font-medium", STATE_STYLE[rule.state])}>{STATE_LABEL[rule.state]}</span>
        {jumpable ? (
          <button
            type="button"
            onClick={() => onJump(rule)}
            className="text-left font-mono text-foreground underline decoration-dotted underline-offset-2 hover:decoration-solid"
          >
            {sentence}
          </button>
        ) : (
          <span className="font-mono text-foreground">{sentence}</span>
        )}
        {rule.severity === "degraded" && <span className="text-muted-foreground">(degrades)</span>}
        {decided && (
          <span className="rounded border border-border bg-surface-inset px-1 text-muted-foreground">
            decided the verdict
          </span>
        )}
      </div>
      {rule.state === "skipped" ? (
        <p className="text-xs text-muted-foreground">skipped: field not present</p>
      ) : rule.state === "pass" ? undefined : (
        <p className="text-xs text-muted-foreground">
          Expected {expected || phrase}
          {rule.actual !== undefined && (
            <>
              , got <span className="font-mono text-foreground">{rule.actual}</span>
              {typeWord(rule.actualType) && ` (${typeWord(rule.actualType)})`}
            </>
          )}
          {rule.reason ? `. ${rule.reason}` : ""}
          {rule.message ? ` ${rule.message}` : ""}
        </p>
      )}
    </li>
  );
}

/** Failing and erroring rules first, grouped All / Any / None, each with expected vs actual. */
export function RulesPanel({
  result,
  viewerId,
  onJump,
}: {
  result: ResultEnvelope;
  viewerId: string;
  onJump?: (rule: ResultRuleOutcome) => void;
}) {
  const rules = result.rules ?? [];
  if (rules.length === 0) return null;
  const counts = ruleCounts({ rules, groups: result.groups });
  const blocks = orderRuleBlocks({ rules, groups: result.groups });
  const decided = new Set(result.decidedBy);
  return (
    <section aria-label="Rules" className="flex flex-col gap-2">
      <h3 className="text-xs font-medium text-muted-foreground">
        Rules · {counts.fail + counts.error} failing, {counts.pass} passing
        {counts.skipped > 0 ? `, ${counts.skipped} skipped` : ""}
      </h3>
      <ul className="flex flex-col gap-1.5">
        {blocks.map((block) =>
          block.kind === "rule" ? (
            <RuleRow
              key={block.rule.ruleId}
              rule={block.rule}
              viewerId={viewerId}
              decided={decided.has(block.rule.ruleId)}
              onJump={onJump}
            />
          ) : (
            <li key={block.group.groupId} className="rounded border border-border bg-card p-2">
              <div className="mb-1 flex items-center gap-2 text-xs">
                <span className={cn("font-medium", STATE_STYLE[block.group.state])}>
                  {STATE_LABEL[block.group.state]}
                </span>
                <span className="text-foreground">
                  {block.group.label ?? MODE_LABEL[block.group.mode]}
                </span>
                {block.group.label && (
                  <span className="text-muted-foreground">({MODE_LABEL[block.group.mode].toLowerCase()})</span>
                )}
                {decided.has(block.group.groupId) && (
                  <span className="rounded border border-border bg-surface-inset px-1 text-muted-foreground">
                    decided the verdict
                  </span>
                )}
              </div>
              <ul className="flex flex-col gap-1 pl-3">
                {block.rules.map((rule) => (
                  <RuleRow
                    key={rule.ruleId}
                    rule={rule}
                    viewerId={viewerId}
                    decided={decided.has(rule.ruleId)}
                    onJump={onJump}
                  />
                ))}
              </ul>
            </li>
          ),
        )}
      </ul>
    </section>
  );
}

/** Waterfall bars plus a real table of the same numbers. */
export function TimingPanel({ timings }: { timings: ResultTimings }) {
  const total =
    timings.totalMs ?? timings.phases.reduce((sum, phase) => sum + phase.ms, 0);
  let offset = 0;
  return (
    <section aria-label="Timing" className="flex flex-col gap-2">
      <div aria-hidden className="flex flex-col gap-1">
        {timings.phases.map((phase) => {
          const left = total > 0 ? (offset / total) * 100 : 0;
          const width = total > 0 ? Math.max((phase.ms / total) * 100, 0.5) : 0;
          offset += phase.ms;
          return (
            <div key={phase.id} className="flex items-center gap-2 text-xs">
              <span className="w-20 shrink-0 text-muted-foreground">{phase.label}</span>
              <div className="relative h-2 flex-1 rounded-sm bg-surface-inset">
                <div
                  className={cn("absolute h-2 rounded-sm bg-status-info", phase.estimated && "opacity-60")}
                  style={{ left: `${left}%`, width: `${width}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
      <table className="w-full text-left text-xs">
        <caption className="sr-only">Timing by phase</caption>
        <thead className="text-muted-foreground">
          <tr>
            <th scope="col" className="py-0.5 font-medium">Phase</th>
            <th scope="col" className="py-0.5 text-right font-medium">Duration</th>
          </tr>
        </thead>
        <tbody>
          {timings.phases.map((phase) => (
            <tr key={phase.id} className="border-t border-border">
              <th scope="row" className="py-0.5 font-normal text-foreground">
                {phase.label}
                {phase.estimated && <span className="text-muted-foreground"> (estimated)</span>}
              </th>
              <td className="py-0.5 text-right font-mono text-foreground">{formatDuration(phase.ms)}</td>
            </tr>
          ))}
          <tr className="border-t border-border">
            <th scope="row" className="py-0.5 font-medium text-foreground">Total</th>
            <td className="py-0.5 text-right font-mono font-medium text-foreground">{formatDuration(total)}</td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

function signed(ms: number): string {
  return `${ms > 0 ? "+" : ms < 0 ? "-" : "±"}${formatDuration(Math.abs(ms))}`;
}

function shortValue(value: unknown): string {
  const text = typeof value === "string" ? JSON.stringify(value) : JSON.stringify(value) ?? String(value);
  return text.length > 80 ? `${text.slice(0, 79)}…` : text;
}

/** "What changed" against the comparison run. */
export function DiffPanel({ diff, compareLabel }: { diff: ResultDiff; compareLabel: string }) {
  const timingChanges = diff.timings.filter((timing) => timing.deltaMs !== undefined && timing.deltaMs !== 0);
  const empty =
    !diff.verdict &&
    timingChanges.length === 0 &&
    diff.headers.length === 0 &&
    diff.values.length === 0 &&
    diff.rules.length === 0 &&
    diff.sections.length === 0;
  return (
    <section aria-label={`Changes compared to ${compareLabel}`} className="flex flex-col gap-2 text-xs">
      <h3 className="font-medium text-muted-foreground">Compared to {compareLabel}</h3>
      {empty && <p className="text-muted-foreground">No differences.</p>}
      {diff.verdict && (
        <p>
          Verdict: {VERDICT_LABELS[diff.verdict.before]} → <strong>{VERDICT_LABELS[diff.verdict.after]}</strong>
          {diff.durationDeltaMs !== undefined && ` (${signed(diff.durationDeltaMs)})`}
        </p>
      )}
      {timingChanges.length > 0 && (
        <table className="w-full text-left">
          <caption className="sr-only">Timing changes</caption>
          <thead className="text-muted-foreground">
            <tr>
              <th scope="col" className="font-medium">Phase</th>
              <th scope="col" className="text-right font-medium">Before</th>
              <th scope="col" className="text-right font-medium">After</th>
              <th scope="col" className="text-right font-medium">Change</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {timingChanges.map((timing) => (
              <tr key={timing.id} className="border-t border-border">
                <th scope="row" className="font-sans font-normal">{timing.label}</th>
                <td className="text-right">{timing.before === undefined ? "-" : formatDuration(timing.before)}</td>
                <td className="text-right">{timing.after === undefined ? "-" : formatDuration(timing.after)}</td>
                <td className={cn("text-right", (timing.deltaMs ?? 0) > 0 ? "text-status-down-text" : "text-status-up-text")}>
                  {signed(timing.deltaMs ?? 0)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {diff.rules.length > 0 && (
        <ul className="flex flex-col gap-0.5">
          {diff.rules.map((flip) => (
            <li key={flip.ruleId}>
              Rule <span className="font-mono">{flip.label}</span>: {flip.before} → <strong>{flip.after}</strong>
            </li>
          ))}
        </ul>
      )}
      {diff.sections.length > 0 && (
        <ul>
          {diff.sections.map((section) => (
            <li key={section.id}>
              Section {section.label} {section.change}
            </li>
          ))}
        </ul>
      )}
      {diff.headers.length > 0 && (
        <ul className="flex flex-col gap-0.5 font-mono">
          {diff.headers.map((header) => (
            <li key={`${header.sectionId}:${header.name}`}>
              <ChangeMark kind={header.change} /> {header.name}
              {header.change === "changed" && `: ${header.before} → ${header.after}`}
              {header.change === "added" && `: ${header.after}`}
              {header.change === "removed" && `: ${header.before}`}
            </li>
          ))}
        </ul>
      )}
      {diff.values.length > 0 && (
        <ul className="flex max-h-64 flex-col gap-0.5 overflow-auto font-mono">
          {diff.values.map((change) => (
            <li key={`${change.sectionId}:${change.path}`}>
              <ChangeMark kind={change.change} /> <span className="text-muted-foreground">{change.sectionLabel}</span>{" "}
              {change.path}
              {change.change === "changed" && `: ${shortValue(change.before)} → ${shortValue(change.after)}`}
              {change.change === "added" && `: ${shortValue(change.after)}`}
              {change.change === "removed" && `: ${shortValue(change.before)}`}
            </li>
          ))}
        </ul>
      )}
      {diff.truncated && <p className="text-muted-foreground">More changes are not shown.</p>}
    </section>
  );
}

function ChangeMark({ kind }: { kind: "added" | "removed" | "changed" }) {
  const symbol = kind === "added" ? "+" : kind === "removed" ? "-" : "~";
  return (
    <span
      className={cn(
        kind === "added" && "text-status-up-text",
        kind === "removed" && "text-status-down-text",
        kind === "changed" && "text-status-degraded-text",
      )}
    >
      <span aria-hidden>{symbol}</span>
      <span className="sr-only">{kind}</span>
    </span>
  );
}

export interface ResultVerdictLineProps {
  result: Pick<ResultEnvelope, "verdict" | "summary" | "durationMs" | "stage">;
  /** Word before the verdict, default "Test". */
  subject?: string;
  className?: string;
}

/**
 * The compact verdict for simple pass / fail tests (a connection test, a
 * script dry run): "Test passed in 312 ms" or "Test failed at Connect:
 * ECONNREFUSED ..." with the raw error and a copy button.
 */
export function ResultVerdictLine({ result, subject, className }: ResultVerdictLineProps) {
  const failedStep = result.stage?.steps.find((step) => step.status === "failed");
  const rawError = result.verdict === "passed" ? undefined : (result.stage?.rawError ?? undefined);
  return (
    <div className={cn("flex flex-col gap-1.5", className)} role="status">
      <p className={cn("flex items-center gap-1.5 text-sm", VERDICT_STYLE[result.verdict].split(" ")[1])}>
        <VerdictIcon verdict={result.verdict} />
        <span>
          {failedStep && rawError
            ? `${subject ?? "Test"} failed at ${failedStep.label}`
            : verdictSentence({ result, subject })}
        </span>
      </p>
      {rawError && <ErrorBlock text={rawError} />}
    </div>
  );
}
