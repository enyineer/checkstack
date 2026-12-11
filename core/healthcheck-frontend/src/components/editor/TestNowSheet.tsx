import React, { useMemo, useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  HealthCheckApi,
  type CollectorConfigEntry,
  type CollectorDto,
} from "@checkstack/healthcheck-common";
import type { ResultEnvelope } from "@checkstack/common";
import {
  Button,
  ResultViewer,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Skeleton,
} from "@checkstack/ui";
import { FlaskConical } from "lucide-react";
import { useCollectorCustomView } from "../result-viewers/useCollectorCustomView";
import { nextRuleId, type RuleInput } from "../assertion-builder.logic";
import { draftViewerKinds, ruleFromPick } from "./test-now.logic";

export interface TestNowButtonProps {
  strategyId: string;
  config: Record<string, unknown>;
  collectors: CollectorConfigEntry[];
  availableCollectors: ReadonlyArray<CollectorDto>;
  /** Edit mode: the saved check, so its stored secrets are used. */
  existingConfigurationId?: string;
  /** The "Preview as" system and environment the editor templates with. */
  systemId?: string;
  environmentId?: string;
  disabled?: boolean;
  /** Pick mode: add the rule to the collector entry. */
  onAddRule: (props: { entryId: string; rule: RuleInput }) => void;
}

/**
 * "Test now": run the draft once (nothing is saved) and show the result in
 * the shared ResultViewer, with each collector's custom viewer. Pick mode
 * turns a value into a rule on its collector.
 */
export const TestNowButton: React.FC<TestNowButtonProps> = ({
  strategyId,
  config,
  collectors,
  availableCollectors,
  existingConfigurationId,
  systemId,
  environmentId,
  disabled,
  onAddRule,
}) => {
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<ResultEnvelope>();
  const [picking, setPicking] = useState(false);
  const [added, setAdded] = useState<string>();
  const testNow = healthCheckClient.testNow.useGatedMutation({
    onSuccess: (envelope) => setResult(envelope),
  });

  const viewerKinds = useMemo(
    () => draftViewerKinds({ entries: collectors, collectors: availableCollectors }),
    [collectors, availableCollectors],
  );
  const renderCustomView = useCollectorCustomView({ result, viewerKinds });

  const run = () => {
    setAdded(undefined);
    testNow.mutate({
      strategyId,
      config,
      collectors,
      ...(existingConfigurationId ? { existingConfigurationId } : {}),
      ...(systemId ? { systemId } : {}),
      ...(environmentId ? { environmentId } : {}),
    });
  };

  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setOpen(true);
          run();
        }}
        disabled={disabled || !testNow.allowed || testNow.isPending}
        title={testNow.allowed ? "Run the draft once without saving" : "You cannot test health checks"}
      >
        <FlaskConical className="mr-2 h-4 w-4" />
        Test now
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent size="lg">
          <SheetHeader>
            <SheetTitle>Test now</SheetTitle>
            <SheetDescription>
              Runs the draft once from the core. Nothing is saved.
            </SheetDescription>
          </SheetHeader>
          <SheetBody className="space-y-3">
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant={picking ? "secondary" : "ghost"}
                aria-pressed={picking}
                onClick={() => setPicking((value) => !value)}
                disabled={!result}
              >
                Pick values to add rules
              </Button>
              {added && <span className="text-xs text-muted-foreground">{added}</span>}
            </div>
            {testNow.isPending && !result && <Skeleton variant="card" />}
            {testNow.error && (
              <p className="text-sm text-status-down-text" role="alert">
                {testNow.error.message}
              </p>
            )}
            {result && (
              <ResultViewer
                result={result}
                mode={picking ? "pick" : "inspect"}
                onPick={(pick) => {
                  const made = ruleFromPick({
                    pick,
                    entryIds: collectors.map((entry) => entry.id),
                    ruleId: nextRuleId({
                      items: collectors.find((entry) => pick.sectionId.startsWith(entry.id))?.assertions ?? [],
                    }),
                  });
                  if (!made) {
                    setAdded("That value is not on a check item; pick a collector's value.");
                    return;
                  }
                  onAddRule(made);
                  setAdded(`Added a rule on ${made.rule.field}${made.rule.jsonPath ? ` at ${made.rule.jsonPath}` : ""}.`);
                }}
                onRunAgain={run}
                running={testNow.isPending}
                {...(renderCustomView ? { renderCustomView } : {})}
              />
            )}
          </SheetBody>
        </SheetContent>
      </Sheet>
    </>
  );
};
