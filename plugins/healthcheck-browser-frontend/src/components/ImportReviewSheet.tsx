import React from "react";
import {
  Button,
  Checkbox,
  Label,
  SegmentedControl,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@checkstack/ui";
import { countLabel } from "@checkstack/common";
import { describeStep, type BrowserStep, type RecorderImportResult } from "@checkstack/healthcheck-browser-common";
import { AlertTriangle, KeyRound, ListChecks } from "lucide-react";
import {
  allBound,
  applyBindings,
  bindingProblems,
  defaultBindings,
  importSummary,
  reidAgainst,
  withSuggestedChecks,
  type SecretBinding,
} from "../logic/import-review.logic";
import { SecretBindRow } from "./SecretBindRow";

export type ImportMode = "replace" | "append";

export interface ImportApplied {
  steps: BrowserStep[];
  secretEnv: Record<string, string>;
}

type Imported = Extract<RecorderImportResult, { ok: true }>;

/**
 * Review of an imported Chrome recording before it lands in the editor: the
 * cleaned-up steps as sentences, what the import dropped or could not read,
 * a REQUIRED secret for every typed password or token, and optional checks for
 * the page the recording ended on. Nothing is added until the user confirms,
 * and the confirm button stays off until every secret is bound.
 */
export const ImportReviewSheet: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  result: Imported;
  existingSteps: readonly BrowserStep[];
  existingEnv: Readonly<Record<string, string>>;
  secretNames: readonly string[];
  onApply: (applied: ImportApplied & { mode: ImportMode }) => void;
}> = ({ open, onOpenChange, result, existingSteps, existingEnv, secretNames, onApply }) => {
  const [bindings, setBindings] = React.useState<Record<string, SecretBinding>>(() =>
    defaultBindings({ needs: result.needsSecret, existingEnv }),
  );
  const [chosen, setChosen] = React.useState<ReadonlySet<string>>(new Set());
  const [mode, setMode] = React.useState<ImportMode>("replace");
  const hasExisting = existingSteps.length > 0;
  const bound = allBound({ needs: result.needsSecret, bindings });
  const problems = bindingProblems({ needs: result.needsSecret, bindings });

  const toggle = (id: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(id);
    else next.delete(id);
    setChosen(next);
  };

  const apply = () => {
    if (!bound) return;
    const base = mode === "append" ? existingSteps : [];
    const withChecks = withSuggestedChecks({ steps: result.steps, suggestions: result.suggestedAssertions, chosen });
    const { steps: reided, idMap } = reidAgainst({ existing: base, incoming: withChecks });
    const remapped: Record<string, SecretBinding> = {};
    for (const [original, binding] of Object.entries(bindings)) {
      const mapped = idMap.get(original);
      remapped[mapped === undefined ? original : mapped] = binding;
    }
    const applied = applyBindings({ steps: reided, bindings: remapped, secretEnv: existingEnv });
    onApply({
      steps: [...base, ...applied.steps],
      secretEnv: applied.secretEnv,
      mode,
    });
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent size="lg" data-testid="import-review">
        <SheetHeader>
          <SheetTitle>Review the recording{result.title ? `: ${result.title}` : ""}</SheetTitle>
          <SheetDescription>
            {importSummary({ result })}. Nothing is added until you confirm.
          </SheetDescription>
        </SheetHeader>
        <SheetBody className="space-y-5">
          {result.needsSecret.length > 0 && (
            <section className="space-y-2 rounded-md border border-status-degraded bg-card p-3" aria-labelledby="import-secrets">
              <h3 id="import-secrets" className="flex items-center gap-2 text-sm font-semibold">
                <KeyRound className="h-4 w-4" aria-hidden />
                Bind {result.needsSecret.length === 1 ? "a secret" : "secrets"} (required)
              </h3>
              <p className="text-sm text-muted-foreground">
                What you typed into {result.needsSecret.length === 1 ? "this field" : "these fields"} was not imported,
                so a password never ends up in the check. Choose the stored secret that holds it.
              </p>
              {result.needsSecret.map((need) => {
                const step = result.steps.find((candidate) => candidate.id === need.stepId);
                const binding = bindings[need.stepId];
                if (!step || !binding) return null;
                return (
                  <div key={need.stepId} className="space-y-1.5 rounded-md border border-border bg-surface p-2" data-testid="bind-secret-row">
                    <p className="text-sm font-medium">{describeStep({ step })}</p>
                    <SecretBindRow
                      idPrefix={`bind-${need.stepId}`}
                      binding={binding}
                      secretNames={secretNames}
                      onChange={(next) => setBindings((current) => ({ ...current, [need.stepId]: next }))}
                      {...(problems[need.stepId] ? { error: problems[need.stepId] } : {})}
                    />
                  </div>
                );
              })}
            </section>
          )}

          <section className="space-y-2" aria-labelledby="import-steps">
            <h3 id="import-steps" className="flex items-center gap-2 text-sm font-semibold">
              <ListChecks className="h-4 w-4" aria-hidden />
              Steps
            </h3>
            <ol className="space-y-1" data-testid="import-steps">
              {result.steps.map((step, index) => (
                <li key={step.id} className="flex gap-2 rounded-md border border-border bg-card px-2 py-1.5 text-sm">
                  <span className="w-5 shrink-0 text-right text-muted-foreground tabular-nums">{index + 1}</span>
                  <span className="min-w-0 break-words">{describeStep({ step })}</span>
                </li>
              ))}
            </ol>
            {result.viewport && (
              <p className="text-xs text-muted-foreground">
                Recorded in a {result.viewport.width} x {result.viewport.height} window. Set the device in the check
                settings.
              </p>
            )}
          </section>

          {result.warnings.length > 0 && (
            <section className="space-y-1" aria-labelledby="import-warnings">
              <h3 id="import-warnings" className="flex items-center gap-2 text-sm font-semibold">
                <AlertTriangle className="h-4 w-4 text-status-degraded-text" aria-hidden />
                {countLabel({ count: result.warnings.length, singular: "thing", plural: "things" })} to know
              </h3>
              <ul className="list-disc space-y-0.5 pl-5 text-sm" data-testid="import-warnings">
                {result.warnings.map((warning, index) => (
                  <li key={index}>
                    {warning.recorderIndex === undefined ? "" : `Recorded step ${warning.recorderIndex + 1}: `}
                    {warning.message}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {result.suggestedAssertions.length > 0 && (
            <section className="space-y-2" aria-labelledby="import-checks">
              <h3 id="import-checks" className="text-sm font-semibold">
                Add checks for the last page
              </h3>
              <p className="text-sm text-muted-foreground">
                A flow that only clicks passes even when the last page is wrong. Tick what the check should confirm.
              </p>
              <ul className="space-y-1">
                {result.suggestedAssertions.map((suggestion) => (
                  <li key={suggestion.id}>
                    <Label className="flex cursor-pointer items-start gap-2 rounded-md border border-border bg-card px-2 py-1.5 text-sm font-normal">
                      <Checkbox
                        checked={chosen.has(suggestion.id)}
                        onCheckedChange={(on) => toggle(suggestion.id, on)}
                        aria-label={`Add check: ${describeStep({ step: suggestion.step })}`}
                      />
                      <span className="min-w-0">
                        <span className="block">{describeStep({ step: suggestion.step })}</span>
                        <span className="block text-xs text-muted-foreground">{suggestion.reason}</span>
                      </span>
                    </Label>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {hasExisting && (
            <section className="space-y-1">
              <h3 className="text-sm font-semibold">Your current steps</h3>
              <SegmentedControl<ImportMode>
                ariaLabel="What to do with the current steps"
                value={mode}
                onValueChange={setMode}
                options={[
                  { value: "replace", label: `Replace the ${existingSteps.length} current steps` },
                  { value: "append", label: "Add after them" },
                ]}
              />
            </section>
          )}
        </SheetBody>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-card p-4">
          <p className="text-xs text-muted-foreground" role="status">
            {bound ? "Ready to add." : "Bind every secret to continue."}
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={apply} disabled={!bound} aria-disabled={!bound} data-testid="import-apply">
              Add {countLabel({ count: result.steps.length + chosen.size, singular: "step" })}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
};
