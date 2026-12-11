import { useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  lucideIconSchema,
  resolveRoute,
} from "@checkstack/common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  healthcheckRoutes,
  type HealthCheckStrategyDto,
} from "@checkstack/healthcheck-common";
import { ScopedResourcePicker } from "@checkstack/auth-frontend";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DynamicForm,
  DynamicIcon,
  Label,
  cn,
  type JsonSchema,
  toastSuccess,
  useToast,
  withToast,
} from "@checkstack/ui";
import { HealthCheckApi } from "../api";
import { useCollectors } from "../hooks/useCollectors";
import {
  buildCreateAndAssignInput,
  buildQuickStartDraft,
  createAndStartBlocker,
  quickStartChoices,
  quickStartFieldsSchema,
  quickStartProblems,
  type QuickStartChoice,
  type QuickStartProblem,
} from "./FirstCheckWizard.logic";
import type { QuickStartRouterState } from "./editor/quick-start-draft";

export interface FirstCheckWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function TypeChip({
  choice,
  selected,
  onSelect,
}: {
  choice: QuickStartChoice;
  selected: boolean;
  onSelect: () => void;
}) {
  const icon = lucideIconSchema.safeParse(choice.template.icon ?? choice.strategy.icon);
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "flex items-center gap-2 rounded-md border bg-card px-3 py-2 text-left text-sm transition-colors",
        "hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "border-primary ring-1 ring-primary" : "border-border",
      )}
    >
      <DynamicIcon
        name={icon.success ? icon.data : undefined}
        className="h-4 w-4 shrink-0 text-muted-foreground"
      />
      <span className="font-medium">{choice.template.label}</span>
    </button>
  );
}

/** DOM id of the quick start's system picker (its label points at it). */
const QUICK_START_SYSTEM_ID = "quick-start-system";

export interface QuickStartBodyProps {
  choices: ReadonlyArray<QuickStartChoice>;
  loading: boolean;
  choice: QuickStartChoice | undefined;
  onPick: (choice: QuickStartChoice) => void;
  /** The starter check item's schema has loaded (or there is none). */
  fieldsReady: boolean;
  strategyFields: JsonSchema | undefined;
  itemFields: JsonSchema | undefined;
  strategyValues: Record<string, unknown>;
  itemValues: Record<string, unknown>;
  onStrategyValuesChange: (values: Record<string, unknown>) => void;
  onItemValuesChange: (values: Record<string, unknown>) => void;
  /**
   * Renders the system picker (a caller-scoped resource picker in the app).
   * It must give its control the `id` it receives: the "System" label points
   * at it.
   */
  systemPicker: (props: { id: string }) => ReactNode;
  /** Problems to show (after a "Create and start" attempt). */
  problems: ReadonlyArray<QuickStartProblem>;
}

/** The quick start's content: type chips, the essential fields, the system. */
export function QuickStartBody({
  choices,
  loading,
  choice,
  onPick,
  fieldsReady,
  strategyFields,
  itemFields,
  strategyValues,
  itemValues,
  onStrategyValuesChange,
  onItemValuesChange,
  systemPicker,
  problems,
}: QuickStartBodyProps) {
  return (
    <div className="space-y-5 py-2">
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">What to check</legend>
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading check types...</p>
        ) : choices.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No check types offer a quick start. Open the editor to pick from
            every installed type.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {choices.map((candidate) => (
              <TypeChip
                key={candidate.key}
                choice={candidate}
                selected={candidate.key === choice?.key}
                onSelect={() => onPick(candidate)}
              />
            ))}
          </div>
        )}
      </fieldset>

      {choice && fieldsReady && (
        <div className="space-y-4">
          {choice.template.description && (
            <p className="text-sm text-muted-foreground">
              {choice.template.description}
            </p>
          )}
          {strategyFields && (
            <DynamicForm
              key={`${choice.key}:strategy`}
              schema={strategyFields}
              value={strategyValues}
              onChange={onStrategyValuesChange}
            />
          )}
          {itemFields && (
            <DynamicForm
              key={`${choice.key}:item`}
              schema={itemFields}
              value={itemValues}
              onChange={onItemValuesChange}
            />
          )}
          {!strategyFields && !itemFields && (
            <p className="text-sm text-muted-foreground">
              This type needs no settings to start.
            </p>
          )}
        </div>
      )}

      {choice && (
        <div className="space-y-2">
          <Label htmlFor={QUICK_START_SYSTEM_ID}>System (optional)</Label>
          {systemPicker({ id: QUICK_START_SYSTEM_ID })}
          <p className="text-sm text-muted-foreground">
            The check runs on the systems it is assigned to. You can add more
            in the editor.
          </p>
        </div>
      )}

      {problems.length > 0 && (
        // The alert wraps the list: `role` on the <ul> itself would replace its
        // list role and orphan the <li> items.
        <div role="alert">
          <ul className="space-y-1 text-sm text-destructive">
            {problems.map((problem) => (
              <li key={`${problem.part}:${problem.path}`}>
                {problem.path ? `${problem.path}: ` : ""}
                {problem.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * The health check quick start: pick a type (the strategies' featured
 * templates), fill in only what that type cannot work without (rendered from
 * the config schemas), optionally pick a system, then continue in the full
 * editor with the draft, or create and start the check right away.
 */
export function FirstCheckWizard({ open, onOpenChange }: FirstCheckWizardProps) {
  const toast = useToast();
  const navigate = useNavigate();
  const healthCheckClient = usePluginClient(HealthCheckApi);

  const strategiesQuery = healthCheckClient.getStrategies.useQuery(
    {},
    { enabled: open },
  );
  const choices = useMemo(
    () => quickStartChoices({ strategies: strategiesQuery.data ?? [] }),
    [strategiesQuery.data],
  );

  const [choiceKey, setChoiceKey] = useState<string>();
  const [strategyValues, setStrategyValues] = useState<Record<string, unknown>>({});
  const [itemValues, setItemValues] = useState<Record<string, unknown>>({});
  const [systemId, setSystemId] = useState<string>();
  const [attempted, setAttempted] = useState(false);

  const choice = choices.find((candidate) => candidate.key === choiceKey);
  const { collectors: collectorDefs } = useCollectors(choice?.strategy.id ?? "", {
    enabled: open,
  });
  const starter = choice?.template.collectors[0];
  const starterDef = collectorDefs.find((def) => def.id === starter?.collectorId);

  const strategyFields = choice
    ? quickStartFieldsSchema({
        schema: choice.strategy.configSchema,
        prefilled: choice.template.config,
      })
    : undefined;
  const itemFields = starterDef
    ? quickStartFieldsSchema({ schema: starterDef.configSchema, prefilled: starter?.config })
    : undefined;

  const draft = choice
    ? buildQuickStartDraft({ choice, strategyValues, itemValues, systemId })
    : undefined;
  const problems =
    draft && choice
      ? quickStartProblems({ draft, strategy: choice.strategy, collectorDefs })
      : [];

  const createAndAssign = healthCheckClient.createAndAssign.useMutation();

  const reset = () => {
    setChoiceKey(undefined);
    setStrategyValues({});
    setItemValues({});
    setSystemId(undefined);
    setAttempted(false);
  };
  const handleOpenChange = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const pick = (next: QuickStartChoice) => {
    if (next.key === choiceKey) return;
    setChoiceKey(next.key);
    setStrategyValues({});
    setItemValues({});
    setAttempted(false);
  };

  const continueInEditor = () => {
    if (!draft) return;
    const state: QuickStartRouterState = { quickStartDraft: draft };
    navigate(resolveRoute(healthcheckRoutes.routes.create), { state });
    handleOpenChange(false);
  };

  const createAndStart = async (strategy: HealthCheckStrategyDto) => {
    setAttempted(true);
    if (!draft || !choice || !systemId || problems.length > 0) return;
    const result = await withToast(
      toast,
      createAndAssign.mutateAsync(
        buildCreateAndAssignInput({
          draft,
          systemId,
          fallbackName: choice.template.label || strategy.displayName,
          collectorDefs,
          newId: () => crypto.randomUUID(),
        }),
      ),
      { fail: "Could not create the health check" },
    );
    if (!result.ok) return;
    toastSuccess(toast, "Health check created and started");
    handleOpenChange(false);
  };

  const fieldsReady = !starter || starterDef !== undefined;
  const blocker = createAndStartBlocker({ hasType: choice !== undefined, systemId });

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Quick start</DialogTitle>
          <DialogDescription>
            The shorter way to a health check: pick what to check and fill in
            only the essentials. Continue in the editor to fine-tune rules and
            alerting, or pick a system and create and start it right away.
          </DialogDescription>
        </DialogHeader>

        <QuickStartBody
          choices={choices}
          loading={strategiesQuery.isLoading}
          choice={choice}
          onPick={pick}
          fieldsReady={fieldsReady}
          strategyFields={strategyFields}
          itemFields={itemFields}
          strategyValues={strategyValues}
          itemValues={itemValues}
          onStrategyValuesChange={setStrategyValues}
          onItemValuesChange={setItemValues}
          systemPicker={({ id }) => (
            <ScopedResourcePicker
              id={id}
              resourceType={catalogResourceTypes.system}
              action="manage"
              noun="system"
              value={systemId}
              onChange={setSystemId}
            />
          )}
          problems={attempted ? problems : []}
        />

        <DialogFooter className="flex flex-wrap items-center gap-2 sm:justify-end">
          {blocker && (
            <p id="quick-start-create-hint" className="mr-auto text-sm text-muted-foreground">
              {blocker}
            </p>
          )}
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              if (choice) void createAndStart(choice.strategy);
            }}
            disabled={blocker !== undefined || createAndAssign.isPending}
            aria-describedby={blocker ? "quick-start-create-hint" : undefined}
          >
            {createAndAssign.isPending ? "Creating..." : "Create and start"}
          </Button>
          <Button
            type="button"
            onClick={continueInEditor}
            disabled={!draft || createAndAssign.isPending}
          >
            Continue in editor
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
