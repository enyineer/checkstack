import { useMemo, useState } from "react";
import { Link } from "react-router";
import { resolveRoute } from "@checkstack/common";
import {
  readyData,
  usePluginClient,
  useQueryClient,
} from "@checkstack/frontend-api";
import {
  HealthCheckApi,
  healthcheckRoutes,
  type HealthCheckConfiguration,
} from "@checkstack/healthcheck-common";
import { type LogPattern } from "@checkstack/logstream-common";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DurationInput,
  FormError,
  Label,
  NumberInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";
import { LogstreamApi } from "@checkstack/logstream-common";
import { useManageableSystems } from "../../hooks/usePatternAlertAccess";
import {
  MAX_WINDOW_MINUTES,
  buildPatternAlertDraft,
  describePatternAlert,
  suggestAlertDefaults,
  validateAlertForm,
} from "../../lib/pattern-alert.logic";
import { PatternTemplate } from "../PatternTemplate";

export interface CreatePatternAlertDialogProps {
  /** The pattern to alert on; the dialog is open while this is non-null. */
  pattern: LogPattern | null;
  streamName: string;
  onClose: () => void;
}

type Step = "edit" | "review" | "done";
type Issue = { path: Array<string | number>; message: string };

/**
 * "Alert when this pattern appears". The alert is a health check (logstream
 * strategy + pattern-occurrence collector, the mechanism the
 * `logstream.log-pattern-alerts` AI guidance describes). Like an agent's
 * `healthcheck.propose`, the draft is first validated against the live
 * registries (`validateConfiguration`, nothing is written) and summarised for
 * the user to confirm; only then is it created with `createAndAssign`.
 *
 * One alert per pattern: when one already watches the pattern (a server-side
 * lookup as the caller), the dialog shows it and links to it instead of
 * offering to create another. The server refuses a duplicate create too.
 */
export function CreatePatternAlertDialog({
  pattern,
  streamName,
  onClose,
}: CreatePatternAlertDialogProps) {
  return (
    <Dialog open={pattern !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="default">
        {pattern && (
          <PatternAlertForm
            key={pattern.id}
            pattern={pattern}
            streamName={streamName}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function PatternAlertForm({
  pattern,
  streamName,
  onClose,
}: {
  pattern: LogPattern;
  streamName: string;
  onClose: () => void;
}) {
  const logClient = usePluginClient(LogstreamApi);
  const healthClient = usePluginClient(HealthCheckApi);
  const queryClient = useQueryClient();

  const defaults = useMemo(
    () => suggestAlertDefaults({ band: pattern.band }),
    [pattern.band],
  );
  const [threshold, setThreshold] = useState<number | undefined>(defaults.threshold);
  const [windowMinutes, setWindowMinutes] = useState<number | undefined>(
    defaults.windowMinutes,
  );
  const [systemId, setSystemId] = useState("");
  const [step, setStep] = useState<Step>("edit");
  const [issues, setIssues] = useState<Issue[]>([]);
  const [created, setCreated] = useState<HealthCheckConfiguration | undefined>();
  const [collectorEntryId] = useState(() => crypto.randomUUID());

  // Ordering only (linked systems first): an unread list sorts by name.
  const links = logClient.listSystemLinks.useGatedQuery({
    streamId: pattern.streamId,
  });
  // Alerts that already watch this pattern, as the caller may see them. A
  // duplicate hint only: the server still refuses a duplicate create.
  const existingAlerts = logClient.listPatternAlerts.useGatedQuery({
    streamId: pattern.streamId,
    patternId: pattern.id,
  });
  // Offer only systems the caller may attach a check to (RLAC lock-step with
  // createAndAssign's parent on catalog.system manage).
  const { systems: manageable, loading: systemsLoading } =
    useManageableSystems();
  const linksData = readyData(links);
  const linkedIds = useMemo(() => linksData?.systemIds ?? [], [linksData]);
  const sortedSystems = useMemo(
    () =>
      [...manageable].toSorted((a, b) => {
        const aLinked = linkedIds.includes(a.id) ? 0 : 1;
        const bLinked = linkedIds.includes(b.id) ? 0 : 1;
        return aLinked - bLinked || a.name.localeCompare(b.name);
      }),
    [manageable, linkedIds],
  );
  // Default to the first system the stream is linked to.
  const effectiveSystemId = systemId || sortedSystems[0]?.id || "";

  // An emptied input is NaN, which the validator reports inline.
  const thresholdValue = threshold ?? Number.NaN;
  const windowValue = windowMinutes ?? Number.NaN;
  const errors = validateAlertForm({
    threshold: thresholdValue,
    windowMinutes: windowValue,
    systemId: effectiveSystemId,
  });
  const valid = Object.keys(errors).length === 0;

  const validateMutation = healthClient.validateConfiguration.useMutation({
    toast: { fail: "Could not check the alert" },
    onSuccess: (result) => {
      setIssues(result.valid ? [] : result.errors);
      setStep("review");
    },
  });
  // The alert shows up in the pattern's alert lists (a logstream query).
  const refreshAlerts = () =>
    queryClient.invalidateQueries({ queryKey: [["logstream"]] });
  const createMutation = healthClient.createAndAssign.useGatedMutation({
    toast: { fail: "Could not create the alert" },
    gateInput: { systemId: effectiveSystemId },
    onSuccess: (configuration) => {
      void refreshAlerts();
      setCreated(configuration);
      setStep("done");
    },
    onError: () => {
      // A refused duplicate means the list above was stale.
      void refreshAlerts();
    },
  });

  const draft = () =>
    buildPatternAlertDraft({
      pattern,
      streamName,
      threshold: thresholdValue,
      windowMinutes: windowValue,
      collectorEntryId,
    });

  const review = () => validateMutation.mutate(draft());

  const systemName = sortedSystems.find(
    (system) => system.id === effectiveSystemId,
  )?.name;

  const alertsList = readyData(existingAlerts)?.alerts ?? [];
  if (step !== "done" && alertsList.length > 0) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>This pattern already has an alert</DialogTitle>
          <DialogDescription>
            One alert per pattern keeps notifications from doubling up. Open
            the existing alert to change its threshold or window.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <div className="rounded-md border border-border bg-surface-inset px-3 py-2">
            <PatternTemplate template={pattern.template} />
          </div>
          <ul className="space-y-1 text-sm" data-testid="existing-pattern-alerts">
            {alertsList.map((alert) => (
              <li key={alert.id}>
                <Link
                  to={resolveRoute(healthcheckRoutes.routes.edit, {
                    configId: alert.id,
                  })}
                  className="text-primary hover:underline"
                >
                  {alert.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <DialogFooter>
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </>
    );
  }

  if (step === "done" && created) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Alert created</DialogTitle>
          <DialogDescription>
            It is running on {systemName ?? "the system"} now and turns
            unhealthy when this pattern appears.
          </DialogDescription>
        </DialogHeader>
        <p className="text-sm">
          <Link
            to={resolveRoute(healthcheckRoutes.routes.edit, {
              configId: created.id,
            })}
            className="text-primary hover:underline"
          >
            {created.name}
          </Link>
        </p>
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Alert when this pattern appears</DialogTitle>
        <DialogDescription>
          Creates a health check on {streamName} that turns unhealthy when the
          pattern shows up. Notifications and incidents follow the system&apos;s
          health.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4 py-2">
        <div className="rounded-md border border-border bg-surface-inset px-3 py-2">
          <PatternTemplate template={pattern.template} />
        </div>

        {step === "edit" ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pattern-alert-threshold">
                  Alert at this many lines
                </Label>
                <NumberInput
                  id="pattern-alert-threshold"
                  value={threshold}
                  onChange={setThreshold}
                  optional
                  integer
                  unit="lines"
                  invalid={errors.threshold !== undefined}
                />
                <FormError>{errors.threshold}</FormError>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pattern-alert-window">Within</Label>
                <DurationInput
                  id="pattern-alert-window"
                  storedAs="min"
                  presets={["5m", "15m", "1h"]}
                  min="1m"
                  max={`${MAX_WINDOW_MINUTES}m`}
                  value={windowMinutes}
                  onChange={setWindowMinutes}
                  invalid={errors.windowMinutes !== undefined}
                />
                <FormError>{errors.windowMinutes}</FormError>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pattern-alert-system">System</Label>
              <Select value={effectiveSystemId} onValueChange={setSystemId}>
                <SelectTrigger id="pattern-alert-system">
                  <SelectValue
                    placeholder={
                      systemsLoading
                        ? "Loading systems..."
                        : "Select a system"
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {sortedSystems.map((system) => (
                    <SelectItem key={system.id} value={system.id}>
                      {system.name}
                      {linkedIds.includes(system.id) ? " (linked to stream)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!systemsLoading && sortedSystems.length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    You cannot manage any system, so you cannot attach an alert.
                  </p>
                )}
              <FormError>
                {sortedSystems.length > 0 ? errors.systemId : undefined}
              </FormError>
            </div>
          </>
        ) : (
          <div className="space-y-2 text-sm" aria-live="polite">
            {issues.length > 0 ? (
              <>
                <p className="font-bold text-foreground">
                  The alert did not validate
                </p>
                <ul className="list-disc space-y-1 pl-5 text-destructive">
                  {issues.map((issue, index) => (
                    <li key={index}>
                      {issue.path.length > 0
                        ? `${issue.path.join(".")}: ${issue.message}`
                        : issue.message}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <>
                <p className="font-bold text-foreground">
                  {draft().name}
                </p>
                <p className="text-muted-foreground">
                  {describePatternAlert({
                    threshold: thresholdValue,
                    windowMinutes: windowValue,
                  })}
                </p>
                <p className="text-muted-foreground">
                  Runs on {systemName ?? "the selected system"}.
                </p>
              </>
            )}
          </div>
        )}
      </div>

      <DialogFooter>
        {step === "edit" ? (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              onClick={review}
              disabled={
                !valid ||
                validateMutation.isPending ||
                existingAlerts.state === "loading"
              }
            >
              {validateMutation.isPending ? "Checking..." : "Review alert"}
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => setStep("edit")}>
              Back
            </Button>
            <Button
              onClick={() =>
                createMutation.mutate({
                  systemId: effectiveSystemId,
                  enabled: true,
                  configuration: draft(),
                })
              }
              disabled={
                issues.length > 0 ||
                !createMutation.allowed ||
                createMutation.isPending
              }
            >
              {createMutation.isPending ? "Creating..." : "Create alert"}
            </Button>
          </>
        )}
      </DialogFooter>
    </>
  );
}
