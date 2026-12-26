import React from "react";
import {
  Button,
  StepBadge,
  StepTestDrawer,
  Panel,
  Subheading,
  FactList,
  CodeBlock,
} from "@checkstack/ui";
import { describeStep, locatorKey, primaryLocator, type BrowserStep, type Locator } from "@checkstack/healthcheck-browser-common";
import { Play } from "lucide-react";
import {
  FAILURE_CLASS_LABELS,
  cardStatus,
  outlineFrame,
  describeMatchCount,
  type StepScreenshot,
  type StepTraceEntry,
} from "../logic/browser-run.logic";
import { candidateText } from "../logic/suggestion.logic";
import { OutlinedScreenshot } from "./OutlinedScreenshot";

/**
 * What a test did at ONE step: the screenshot with the element outlined, how
 * many elements matched, why it failed and the locators the browser found that
 * would work ("Use suggested target"). It opens from the step's badge.
 */
export const StepResultDrawer: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  step: BrowserStep;
  position: number;
  entry: StepTraceEntry | undefined;
  screenshot: StepScreenshot | undefined;
  /** The page before this step (the previous step's screenshot), where an acting step's element sits. */
  beforeScreenshot?: StepScreenshot | undefined;
  /** The page size the box is measured in; defaults to the screenshot's own size. */
  viewport?: { width: number; height: number };
  stale: boolean;
  running: boolean;
  canRun: boolean;
  onRunUpTo: () => void;
  onUseSuggestion: (locator: Locator) => void;
  /** The step has an element target a suggestion can replace. */
  canReplaceTarget: boolean;
  disabled?: boolean;
}> = ({
  open,
  onOpenChange,
  step,
  position,
  entry,
  screenshot,
  beforeScreenshot,
  viewport,
  stale,
  running,
  canRun,
  onRunUpTo,
  onUseSuggestion,
  canReplaceTarget,
  disabled,
}) => {
  const status = cardStatus({ entry, running });
  const failed = entry?.status === "failed";
  const frame = outlineFrame({ stepType: step.type, entry });
  const currentKeys = new Set(
    "target" in step && step.target ? [locatorKey({ locator: primaryLocator({ target: step.target }) })] : [],
  );
  const suggestions = (entry?.suggestions ?? []).filter(
    (suggestion) => !currentKeys.has(locatorKey({ locator: suggestion as Locator })),
  );
  return (
    <StepTestDrawer
      variant="drawer"
      open={open}
      onOpenChange={onOpenChange}
      title={`${position}. ${describeStep({ step })}`}
      description={stale ? "From an earlier test. The steps changed since." : "What the last test did at this step."}
      testId="browser-step-result"
      status={
        <StepBadge
          status={status}
          {...(entry ? { durationMs: entry.durationMs } : {})}
          {...(entry?.variables ? { variableCount: Object.keys(entry.variables).length } : {})}
        />
      }
      actions={
        <Button size="sm" variant="secondary" disabled={disabled || !canRun || running} onClick={onRunUpTo}>
          <Play className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          Run up to this step
        </Button>
      }
      result={
        <div className="space-y-3">
          {entry === undefined && (
            <p className="text-sm text-muted-foreground">
              This step has not run yet. Test the check, or run up to this step.
            </p>
          )}
          {entry && (
            <FactList
              facts={[
                !!entry.failureClass && {
                  label: "What happened",
                  value: (
                    <span className="font-medium text-status-down-text">
                      {FAILURE_CLASS_LABELS[entry.failureClass] ?? entry.failureClass}
                    </span>
                  ),
                },
                entry.matchCount !== undefined && {
                  label: "Elements",
                  value: <span data-testid="match-count">{describeMatchCount({ count: entry.matchCount })}</span>,
                },
                entry.locatorUsed !== undefined &&
                  entry.locatorUsed > 0 && {
                    label: "Locator used",
                    value: `Fallback ${entry.locatorUsed}: the first locator found nothing`,
                  },
                entry.attempts !== undefined && entry.attempts > 1 && { label: "Attempts", value: entry.attempts },
              ]}
            />
          )}
          {entry?.message && (
            <Panel surface="inset" padding="sm" className="font-mono text-xs" role={failed ? "alert" : undefined}>
              {entry.message}
            </Panel>
          )}
          {frame === "before" && beforeScreenshot && (
            <figure className="space-y-1">
              <figcaption className="text-xs font-medium text-muted-foreground">
                Before this step: the element it used
              </figcaption>
              <OutlinedScreenshot
                src={beforeScreenshot.src}
                alt={`The page before step ${position}`}
                {...(viewport ? { viewport } : {})}
                outlines={entry?.box ? [{ box: entry.box, tone: "primary" }] : []}
              />
            </figure>
          )}
          {screenshot?.omitted === undefined ? null : (
            <p
              data-testid="screenshot-omitted"
              className="rounded-md border border-dashed border-border bg-surface-inset p-2 text-xs text-muted-foreground"
            >
              {screenshot.omitted}
            </p>
          )}
          {screenshot && screenshot.omitted === undefined ? (
            <figure className="space-y-1">
              {frame === "before" && beforeScreenshot && (
                <figcaption className="text-xs font-medium text-muted-foreground">After this step</figcaption>
              )}
              <OutlinedScreenshot
                src={screenshot.src}
                alt={`The page after step ${position}`}
                {...(viewport ? { viewport } : {})}
                outlines={frame === "own" && entry?.box ? [{ box: entry.box, tone: failed ? "danger" : "primary" }] : []}
              />
            </figure>
          ) : (
            entry &&
            screenshot === undefined && (
              <p className="text-xs text-muted-foreground">
                No screenshot was kept for this step. Set Screenshots to &quot;Every step&quot; in the check settings, or run
                the test from here, which keeps one for every step.
              </p>
            )
          )}
          {entry?.variables && Object.keys(entry.variables).length > 0 && (
            <div>
              <Subheading headingLevel={4}>Saved values</Subheading>
              <ul className="mt-1 space-y-0.5 text-sm">
                {Object.entries(entry.variables).map(([name, value]) => (
                  <li key={name}>
                    <code className="font-mono text-xs">{name}</code>: {value}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {entry?.console && entry.console.length > 0 && (
            <CodeBlock code={entry.console.join("\n")} ariaLabel="Browser console" maxHeight="sm" />
          )}
          {suggestions.length > 0 && canReplaceTarget && (
            <div className="space-y-2" data-testid="suggestions">
              <Subheading headingLevel={4}>The browser found these instead</Subheading>
              <ul className="space-y-1">
                {suggestions.map((suggestion, index) => (
                  <Panel as="li" key={index} padding="sm" className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-sm">{candidateText({ suggestion })}</span>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={disabled}
                      onClick={() => onUseSuggestion(suggestion as Locator)}
                    >
                      Use suggested target
                    </Button>
                  </Panel>
                ))}
              </ul>
            </div>
          )}
        </div>
      }
    />
  );
};
