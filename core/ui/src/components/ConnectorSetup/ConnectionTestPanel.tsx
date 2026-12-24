import React from "react";
import { CheckCircle2, ChevronDown, ChevronRight, CircleExclamationPoint, Hourglass, Loader2, Play } from "lucide-react";
import { cn, focusRing, touchHitArea } from "../../utils";
import { Alert, AlertContent, AlertDescription, AlertIcon, AlertTitle } from "../Alert";
import { Button } from "../Button";
import { usePerformance } from "../PerformanceProvider";
import {
  testDurationNote,
  rejectionToResult,
  type ConnectionTestResult,
  type ConnectionTestState,
} from "./connection-test.logic";

export {
  connectionTestResultSchema,
  type ConnectionTestResult,
} from "./connection-test.logic";

export interface ConnectionTestPanelProps {
  /** Runs the test with the page's current draft. A rejection shows as a failure. */
  onTest: () => Promise<ConnectionTestResult>;
  /** The test cannot run (e.g. the form is incomplete). */
  disabled?: boolean;
  /** Why it cannot run, shown instead of the hint. */
  disabledReason?: string;
  /** Idle text (default: a generic line). It may hold a `SettingsLink`. */
  idleHint?: React.ReactNode;
  /**
   * Change it when the draft changes: the shown result belongs to the old
   * draft, so it clears (and a run still in flight is discarded).
   */
  resetKey?: string | number;
  className?: string;
}

function FailureDetails({ details }: { details: string }) {
  const [open, setOpen] = React.useState(false);
  const id = React.useId();
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className={cn(focusRing, touchHitArea, "flex items-center gap-1 rounded text-xs text-muted-foreground hover:text-foreground")}
      >
        {open ? <ChevronDown className="size-3.5" aria-hidden /> : <ChevronRight className="size-3.5" aria-hidden />}
        {open ? "Hide details" : "Show details"}
      </button>
      <pre
        id={id}
        hidden={!open}
        className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-surface-inset p-2 font-mono text-xs"
      >
        {details}
      </pre>
    </div>
  );
}

/**
 * The body of a setup page's "Test" section: run the connection against the
 * current draft and show the outcome (success with its duration, or the
 * failure with collapsible technical details). The outcome stays until
 * `resetKey` changes, so an edit never leaves a stale green check behind.
 */
export function ConnectionTestPanel({
  onTest,
  disabled = false,
  disabledReason,
  idleHint = "Check that Checkstack can reach the service with these settings before you save.",
  resetKey,
  className,
}: ConnectionTestPanelProps): React.ReactElement {
  const { isLowPower } = usePerformance();
  const [state, setState] = React.useState<ConnectionTestState>({ phase: "idle" });
  const runs = React.useRef(0);
  const mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // A changed draft invalidates the shown result and any run in flight.
  const seenKey = React.useRef(resetKey);
  React.useEffect(() => {
    if (seenKey.current === resetKey) return;
    seenKey.current = resetKey;
    runs.current += 1;
    setState({ phase: "idle" });
  }, [resetKey]);

  const run = async () => {
    runs.current += 1;
    const token = runs.current;
    setState({ phase: "running", token });
    let result: ConnectionTestResult;
    try {
      result = await onTest();
    } catch (error) {
      result = rejectionToResult({ error });
    }
    if (!mounted.current || runs.current !== token) return;
    setState({ phase: "done", result });
  };

  const running = state.phase === "running";
  const duration =
    state.phase === "done" ? testDurationNote({ durationMs: state.result.durationMs }) : undefined;
  const SpinnerIcon = isLowPower ? Hourglass : Loader2;
  return (
    <div className={cn("space-y-3", className)}>
      {/* Beside the button the text gets a few words per line on a phone: there it is above. */}
      <div className="flex flex-col-reverse items-start gap-3 min-[480px]:flex-row min-[480px]:items-center">
        <Button variant="secondary" onClick={() => void run()} disabled={disabled || running}>
          {running ? (
            <SpinnerIcon className={cn("size-4", !isLowPower && "animate-spin")} aria-hidden />
          ) : (
            <Play className="size-4" aria-hidden />
          )}
          {running ? "Testing..." : state.phase === "done" ? "Run test again" : "Run test"}
        </Button>
        {state.phase === "idle" && (
          <p className="min-w-0 text-sm min-[480px]:flex-1 text-muted-foreground">
            {disabled && disabledReason ? disabledReason : idleHint}
          </p>
        )}
        {running && (
          <p role="status" className="text-sm text-muted-foreground">
            Connecting with the current settings.
          </p>
        )}
      </div>
      {state.phase === "done" && state.result.ok && (
        <Alert tone="success">
          <AlertIcon>
            <CheckCircle2 className="size-4" aria-hidden />
          </AlertIcon>
          <AlertContent>
            <AlertTitle>Connection works</AlertTitle>
            <AlertDescription>
              {state.result.message}
              {duration && ` (${duration})`}
            </AlertDescription>
          </AlertContent>
        </Alert>
      )}
      {state.phase === "done" && !state.result.ok && (
        <Alert tone="danger">
          <AlertIcon>
            <CircleExclamationPoint className="size-4" aria-hidden />
          </AlertIcon>
          <AlertContent>
            <AlertTitle>Connection failed</AlertTitle>
            <AlertDescription>
              {state.result.message}
              {duration && ` (${duration})`}
            </AlertDescription>
            {state.result.details && <FailureDetails details={state.result.details} />}
          </AlertContent>
        </Alert>
      )}
    </div>
  );
}
