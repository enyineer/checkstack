import { useMemo, useState } from "react";
import { Link } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { usePluginClient } from "@checkstack/frontend-api";
import { useManageableResources } from "@checkstack/auth-frontend";
import {
  catalogAccess,
  CatalogApi,
  catalogResourceTypes,
} from "@checkstack/catalog-common";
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
  FormError,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toastError,
  useToast,
} from "@checkstack/ui";
import { LogstreamApi } from "@checkstack/logstream-common";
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
  const catalogClient = usePluginClient(CatalogApi);
  const healthClient = usePluginClient(HealthCheckApi);
  const toast = useToast();

  const defaults = useMemo(
    () => suggestAlertDefaults({ band: pattern.band }),
    [pattern.band],
  );
  const [threshold, setThreshold] = useState(String(defaults.threshold));
  const [windowMinutes, setWindowMinutes] = useState(
    String(defaults.windowMinutes),
  );
  const [systemId, setSystemId] = useState("");
  const [step, setStep] = useState<Step>("edit");
  const [issues, setIssues] = useState<Issue[]>([]);
  const [created, setCreated] = useState<HealthCheckConfiguration | undefined>();
  const [collectorEntryId] = useState(() => crypto.randomUUID());

  const links = logClient.listSystemLinks.useQuery({
    streamId: pattern.streamId,
  });
  const systemsQuery = catalogClient.getSystems.useQuery({});
  // Offer only systems the caller may attach a check to (RLAC lock-step with
  // createAndAssign's parentScope on catalog.system manage).
  const { manageable, loading: accessLoading } = useManageableResources({
    items: systemsQuery.data?.systems ?? [],
    getId: (system) => system.id,
    accessRule: catalogAccess.system.manage,
    objectType: catalogResourceTypes.system,
  });
  const linkedIds = useMemo(() => links.data?.systemIds ?? [], [links.data]);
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

  const thresholdValue = Number(threshold);
  const windowValue = Number(windowMinutes);
  const errors = validateAlertForm({
    threshold: thresholdValue,
    windowMinutes: windowValue,
    systemId: effectiveSystemId,
  });
  const valid = Object.keys(errors).length === 0;

  const validateMutation = healthClient.validateConfiguration.useMutation();
  const createMutation = healthClient.createAndAssign.useGatedMutation({
    gateInput: { systemId: effectiveSystemId },
    onSuccess: (configuration) => {
      setCreated(configuration);
      setStep("done");
    },
    onError: (error) =>
      toastError(toast, "Could not create the alert", error),
  });

  const draft = () =>
    buildPatternAlertDraft({
      pattern,
      streamName,
      threshold: thresholdValue,
      windowMinutes: windowValue,
      collectorEntryId,
    });

  const review = async () => {
    try {
      const result = await validateMutation.mutateAsync(draft());
      setIssues(result.valid ? [] : result.errors);
      setStep("review");
    } catch (error) {
      toastError(toast, "Could not check the alert", error);
    }
  };

  const systemName = sortedSystems.find(
    (system) => system.id === effectiveSystemId,
  )?.name;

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
                <Input
                  id="pattern-alert-threshold"
                  type="number"
                  min={1}
                  inputMode="numeric"
                  value={threshold}
                  onChange={(event) => setThreshold(event.target.value)}
                  aria-invalid={errors.threshold !== undefined}
                />
                <FormError>{errors.threshold}</FormError>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pattern-alert-window">
                  Within (minutes)
                </Label>
                <Input
                  id="pattern-alert-window"
                  type="number"
                  min={1}
                  max={MAX_WINDOW_MINUTES}
                  inputMode="numeric"
                  value={windowMinutes}
                  onChange={(event) => setWindowMinutes(event.target.value)}
                  aria-invalid={errors.windowMinutes !== undefined}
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
                      systemsQuery.isLoading || accessLoading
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
              {!systemsQuery.isLoading &&
                !accessLoading &&
                sortedSystems.length === 0 && (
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
              onClick={() => void review()}
              disabled={!valid || validateMutation.isPending}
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
