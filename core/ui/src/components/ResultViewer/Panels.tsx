import React, { useState } from "react";
import { SHELL_STICKY_TOP_CLASS } from "../../shell-scroll";
import {
  formatDuration,
  type ResultEnvelope,
  type ResultGroupOutcome,
  type ResultRuleOutcome,
  type ResultStage,
  type ResultTimings,
  type ResultVerdict,
  RESULT_VERDICT_WORD,
} from "@checkstack/common";
import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Copy,
  MinusCircle,
  MoreVertical,
  RotateCw,
  XCircle,
} from "lucide-react";
import { NoValue } from "../NoValue";
import { cn, focusRing, touchTargetHeight } from "../../utils";
import { TableScroller } from "../TableScroller";
import { Button } from "../Button";
import { StatusBadge } from "../status/StatusBadge";
import { Popover, PopoverContent, PopoverTrigger } from "../Popover";
import { DropdownMenuItem, MenuList } from "../Menu";
import {
  groupItemErrors,
  orderRuleBlocks,
  ruleBlocksByItem,
  type RuleBlock,
  outcomePresentation,
  outcomeSentence,
  ruleCounts,
  ruleDomId,
  type OutcomePresentation,
  verdictSentence,
} from "./highlights.logic";
import type { ResultDiff } from "./diff.logic";
import { copyText } from "./SectionViews";

/** A measured duration in the shared compact style ("312ms", "1.4s"). */
const measuredDuration = (ms: number): string =>
  formatDuration({ ms, style: "compact", fractional: true });

/** The shared status vocabulary: the same glyph + word every list uses. */
const VERDICT_STATUS: Record<ResultVerdict, "up" | "degraded" | "down"> = {
  passed: "up",
  degraded: "degraded",
  failed: "down",
  transportFailure: "down",
  error: "down",
};

const VERDICT_TEXT: Record<ResultVerdict, string> = {
  passed: "text-status-up-text",
  degraded: "text-status-degraded-text",
  failed: "text-status-down-text",
  transportFailure: "text-status-down-text",
  error: "text-status-down-text",
};

function VerdictIcon({ verdict, className }: { verdict: ResultVerdict; className?: string }) {
  const props = { className: cn("size-4 shrink-0", className), "aria-hidden": true } as const;
  if (verdict === "passed") return <CheckCircle2 {...props} />;
  if (verdict === "degraded") return <AlertTriangle {...props} />;
  return <XCircle {...props} />;
}

function VerdictPill({ verdict }: { verdict: ResultVerdict }) {
  return (
    <StatusBadge status={VERDICT_STATUS[verdict]} label={RESULT_VERDICT_WORD[verdict]} />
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
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div
      className={cn(
        "z-10 flex flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-2",
        // Pins below the shell's sticky top bar when the page scrolls the
        // document; overlay surfaces reset the offset (Sheet/Dialog).
        sticky && `sticky ${SHELL_STICKY_TOP_CLASS}`,
      )}
    >
      <VerdictPill verdict={result.verdict} />
      {/* A 12rem basis makes the header WRAP the summary onto its own line in a
          narrow panel (Test panel, step test) instead of squeezing it to "S…".
          The summary is the run's one-line why: it wraps (up to three lines)
          rather than cutting the rule off mid-sentence. */}
      <span
        className="line-clamp-3 min-w-0 grow basis-48 break-words text-sm text-foreground"
        title={result.summary}
        data-testid="result-summary"
      >
        {result.summary}
      </span>
      {result.durationMs !== undefined && (
        <span className="font-mono text-xs text-muted-foreground">
          {measuredDuration(result.durationMs)}
        </span>
      )}
      {result.location && <Chip>{result.location.label}</Chip>}
      {result.environment && <Chip>{result.environment.label}</Chip>}
      {onRunAgain && (
        <Button size="sm" variant="secondary" onClick={onRunAgain} disabled={running}>
          <RotateCw className="size-3.5" aria-hidden />
          {running ? "Running…" : "Run again"}
        </Button>
      )}
      <Popover open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverTrigger asChild>
          <Button
            size="sm"
            variant="ghost"
            className="h-8 w-8 p-0 sm:h-7 sm:w-7"
            aria-label="More actions"
            title="More actions"
          >
            <MoreVertical className="size-4" aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-48 p-1">
          <MenuList ariaLabel="Result actions" onClose={() => setMenuOpen(false)}>
            <DropdownMenuItem
              icon={<Copy className="size-4" aria-hidden />}
              onClick={() => {
                void copyText(JSON.stringify(result, null, 2)).then(() => setCopied(true));
              }}
            >
              {copied ? "Copied" : "Copy JSON"}
            </DropdownMenuItem>
          </MenuList>
        </PopoverContent>
      </Popover>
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
                  {measuredDuration(step.durationMs)}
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
      <pre className="min-w-0 flex-1 whitespace-pre-wrap font-mono text-xs text-status-down-text [overflow-wrap:anywhere]">
        {text}
      </pre>
      <Button size="sm" variant="ghost" onClick={() => void copyText(text)} aria-label="Copy error">
        <Copy className="size-3.5" aria-hidden />
      </Button>
    </div>
  );
}

const STATE_STYLE: Record<OutcomePresentation["state"], string> = {
  fail: "text-status-down-text",
  error: "text-status-degraded-text",
  pass: "text-status-up-text",
  skipped: "text-muted-foreground",
  neutral: "text-muted-foreground",
};

const STATE_LABEL: Record<ResultRuleOutcome["state"], string> = {
  fail: "Failed",
  error: "Error",
  pass: "Passed",
  skipped: "Skipped",
};

const MODE_LABEL = { all: "All of", any: "Any of", none: "None of" } as const;

/** A sentence that jumps to its value in the result below: a dotted underline, solid under the pointer. */
const JUMP_CLASS = cn(
  "rounded-sm text-foreground underline decoration-dotted underline-offset-2 hover:decoration-solid",
  focusRing,
  touchTargetHeight,
);

function RuleRow({
  rule,
  group,
  viewerId,
  decided,
  onJump,
}: {
  rule: ResultRuleOutcome;
  /** The group the rule is a member of: decides how its own result reads. */
  group?: Pick<ResultGroupOutcome, "mode" | "state">;
  viewerId: string;
  decided: boolean;
  onJump?: (rule: ResultRuleOutcome) => void;
}) {
  const sentence = outcomeSentence(rule);
  const shown = outcomePresentation({ rule, ...(group ? { group } : {}) });
  const jumpable = rule.location !== undefined && onJump !== undefined;
  return (
    <li
      id={ruleDomId({ viewerId, ruleId: rule.ruleId })}
      className={cn(
        "flex flex-col gap-0.5 rounded border bg-card px-2 py-1.5",
        shown.flagged ? "border-status-down" : "border-border",
      )}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={cn("font-medium", STATE_STYLE[shown.state])}>{shown.label}</span>
        {jumpable ? (
          <button
            type="button"
            onClick={() => onJump(rule)}
            className={cn("text-left", JUMP_CLASS)}
          >
            {sentence}
          </button>
        ) : (
          <span className="text-foreground">{sentence}</span>
        )}
        {rule.severity === "degraded" && <span className="text-muted-foreground">(degrades)</span>}
        {decided && (rule.state === "fail" || rule.state === "error") && (
          <span className="rounded border border-border bg-surface-inset px-1 text-muted-foreground">
            decided the verdict
          </span>
        )}
      </div>
      {shown.detail && <p className="text-xs text-muted-foreground">{shown.detail}</p>}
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
  const byItem = ruleBlocksByItem(blocks);
  const decided = new Set(result.decidedBy);
  return (
    <section aria-label="Rules" className="flex flex-col gap-2">
      <h3 className="text-xs font-medium text-muted-foreground">
        Rules · {counts.fail + counts.error} failing, {counts.pass} passing
        {counts.skipped > 0 ? `, ${counts.skipped} skipped` : ""}
      </h3>
      {byItem ? (
        // Several check items: each item's rules under its name, so a rule
        // is never read against the wrong collector. The name selects the
        // item's tab.
        <ul className="flex flex-col gap-2">
          {byItem.map((item) => (
            <li
              key={item.itemId}
              aria-label={item.itemLabel}
              className="flex flex-col gap-1.5 rounded border border-border bg-card p-2"
              data-testid="rules-item"
            >
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {onJump ? (
                  <button
                    type="button"
                    onClick={() => onJump(item.firstRule)}
                    className={cn("text-left font-medium [overflow-wrap:anywhere]", JUMP_CLASS)}
                  >
                    {item.itemLabel}
                  </button>
                ) : (
                  <span className="font-medium text-foreground [overflow-wrap:anywhere]">{item.itemLabel}</span>
                )}
                <span className={item.failing > 0 ? "text-status-down-text" : "text-muted-foreground"}>
                  {item.failing > 0 ? `${item.failing} failing` : "all passing"}
                </span>
              </div>
              <RuleBlockList blocks={item.blocks} decided={decided} viewerId={viewerId} onJump={onJump} />
            </li>
          ))}
        </ul>
      ) : (
        <RuleBlockList blocks={blocks} decided={decided} viewerId={viewerId} onJump={onJump} />
      )}
    </section>
  );
}

/** Rule and group blocks as a list (one item's, or a single-item result's). */
function RuleBlockList({
  blocks,
  decided,
  viewerId,
  onJump,
}: {
  blocks: ReadonlyArray<RuleBlock>;
  decided: ReadonlySet<string>;
  viewerId: string;
  onJump?: (rule: ResultRuleOutcome) => void;
}) {
  return (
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
              {decided.has(block.group.groupId) && block.group.state !== "pass" && (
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
                  group={block.group}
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
  );
}

/**
 * The check items that could not run and why (a script that returned
 * `success: false`, a refused connection), one row per reason. Shown above the
 * rules, which were not graded for those items.
 */
export function ItemErrorsPanel({ result }: { result: Pick<ResultEnvelope, "itemErrors" | "itemCount"> }) {
  const groups = groupItemErrors({
    itemErrors: result.itemErrors ?? [],
    ...(result.itemCount === undefined ? {} : { itemCount: result.itemCount }),
  });
  return (
    <section aria-label="Check items that failed" className="flex flex-col gap-1">
      <ul className="flex flex-col gap-1">
        {groups.map((group) => (
          <li
            key={group.message}
            className="flex items-start gap-2 rounded border border-status-down/40 bg-card px-2 py-1.5 text-xs"
          >
            <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-down-text" aria-hidden />
            <span className="min-w-0 break-words">
              <span className="font-medium text-foreground">{group.title}: </span>
              <span className="text-muted-foreground">{group.message}</span>
              {group.names.length > 0 && (
                <span className="mt-0.5 block text-muted-foreground">{group.names.join(", ")}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * One timing block: per phase its name, waterfall bar and duration, then the
 * total. (It used to draw the bars and then a table of the same numbers,
 * final UX critique L11.) A real list, so the numbers stay readable without
 * the bars.
 */
export function TimingPanel({ timings }: { timings: ResultTimings }) {
  const total =
    timings.totalMs ?? timings.phases.reduce((sum, phase) => sum + phase.ms, 0);
  let offset = 0;
  return (
    <section aria-label="Timing" className="flex flex-col gap-1">
      <ul className="flex flex-col gap-1" aria-label="Timing by phase">
        {timings.phases.map((phase) => {
          const left = total > 0 ? (offset / total) * 100 : 0;
          const width = total > 0 ? Math.max((phase.ms / total) * 100, 0.5) : 0;
          offset += phase.ms;
          return (
            <li key={phase.id} className="flex items-center gap-2 text-xs">
              <span className="w-36 shrink-0 text-muted-foreground">{phase.label}</span>
              <div aria-hidden className="relative h-2 min-w-0 flex-1 rounded-sm bg-surface-inset">
                <div
                  className={cn("absolute h-2 rounded-sm bg-status-info", phase.estimated && "opacity-60")}
                  style={{ left: `${left}%`, width: `${width}%` }}
                />
              </div>
              <span className="w-24 shrink-0 text-right font-mono text-foreground">
                {measuredDuration(phase.ms)}
                {phase.estimated && <span className="font-sans text-muted-foreground"> (est.)</span>}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="flex items-center justify-end gap-2 border-t border-border pt-1 text-xs">
        <span className="font-medium text-foreground">Total</span>
        <span className="w-24 text-right font-mono font-medium text-foreground">{measuredDuration(total)}</span>
      </p>
    </section>
  );
}

/** A difference in words: "+12ms", "-1.4s", or "No change" when nothing would show. */
export function durationChange({ ms }: { ms: number }): string {
  if (Math.abs(ms) < 1) return "No change";
  return `${ms > 0 ? "+" : "-"}${measuredDuration(Math.abs(ms))}`;
}

function changeTone({ ms }: { ms: number }): string {
  if (durationChange({ ms }) === "No change") return "font-sans text-muted-foreground";
  return ms > 0 ? "text-status-down-text" : "text-status-up-text";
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
          Verdict: {RESULT_VERDICT_WORD[diff.verdict.before]} → <strong>{RESULT_VERDICT_WORD[diff.verdict.after]}</strong>
          {diff.durationDeltaMs !== undefined &&
            ` (duration: ${durationChange({ ms: diff.durationDeltaMs }).replace("No", "no")})`}
        </p>
      )}
      {timingChanges.length > 0 && (
        <TableScroller ariaLabel="Timing changes">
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
                <td className="text-right">{timing.before === undefined ? <NoValue /> : measuredDuration(timing.before)}</td>
                <td className="text-right">{timing.after === undefined ? <NoValue /> : measuredDuration(timing.after)}</td>
                <td className={cn("text-right", changeTone({ ms: timing.deltaMs ?? 0 }))}>
                  {durationChange({ ms: timing.deltaMs ?? 0 })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </TableScroller>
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
      <p className={cn("flex items-center gap-1.5 text-sm", VERDICT_TEXT[result.verdict])}>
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
