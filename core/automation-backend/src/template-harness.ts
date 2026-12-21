import { testPluginMetadata } from "@checkstack/common";
import type { PluginMetadata } from "@checkstack/common";
import type { AutomationTemplateInput } from "@checkstack/automation-common";
import type { DefinedAction, DefinedTrigger } from "@checkstack/automation-backend-api";
import { createActionRegistry } from "./action-registry";
import { createTriggerRegistry } from "./trigger-registry";
import { createAutomationTemplateRegistry } from "./template-registry";
import { validateTemplates, type TemplateValidationResult } from "./validate-templates";
import { registerBuiltinTriggers } from "./builtin-triggers";
import {
  logAction,
  notifyUserAction,
  notifyUserArtifactType,
} from "./builtin-actions";
import { aiAnalysisArtifactType, aiAnalyzeAction } from "./ai-action";
import { createCloseProblemAction, createOpenProblemAction, problemArtifactType } from "./problems";
import { createArtifactTypeRegistry } from "./artifact-type-registry";
import { toTriggerDefinition, type AnyEntityTriggerSpec } from "@checkstack/automation-backend-api";
import { createOutcomeRegistry } from "./outcomes/outcome-registry";
import { createTargetProviderRegistry } from "./outcomes/target-registry";
import { compileOutcomes } from "./outcomes/outcome-compiler";
import { createChangeDeriverRegistry } from "./entity/change-derivers";
import type { AutomationTargetProvider } from "@checkstack/automation-backend-api";
import type { DefinedOutcome } from "@checkstack/automation-backend-api";
import type { AutomationOutcomeExtensionPoint } from "@checkstack/automation-backend-api";

const silentLogger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
} as never;

/** The automation platform's own plugin id (owner of the built-in primitives). */
const AUTOMATION_PLUGIN: PluginMetadata = testPluginMetadata({ pluginId: "automation" });

/**
 * What one plugin contributes to the automation registries, for a template
 * validation test. Pass the SAME definitions the plugin registers at boot
 * (its trigger list, its entity's `defineEntityTrigger` specs, its action
 * factory's output), so the test fails exactly when boot would withhold.
 */
export interface TemplateHarnessContribution {
  pluginId: string;
  /** Hook- or setup-backed triggers (`automationTriggerExtensionPoint`). */
  triggers?: ReadonlyArray<DefinedTrigger>;
  /** Entity-driven triggers declared on a `defineEntity` call. */
  entityTriggers?: ReadonlyArray<AnyEntityTriggerSpec>;
  /** Actions (`automationActionExtensionPoint`). */
  actions?: ReadonlyArray<DefinedAction>;
  /**
   * Outcomes (`automationOutcomeExtensionPoint`). Compiled into triggers as
   * at boot, so a template may use an outcome trigger or condition.
   */
  outcomes?: ReadonlyArray<DefinedOutcome>;
  /** Target-dimension providers (`automationTargetProviderExtensionPoint`). */
  targetProviders?: ReadonlyArray<AutomationTargetProvider>;
}

/**
 * Collect the outcome specs a plugin registers (its `register*Outcomes`
 * helper), for `TemplateHarnessContribution.outcomes`. Pass the SAME
 * registration the plugin runs at boot, so a template using one of its
 * outcomes is validated, not reported as unavailable.
 */
export function collectOutcomeSpecs(
  register: (point: AutomationOutcomeExtensionPoint) => void,
): DefinedOutcome[] {
  const specs: DefinedOutcome[] = [];
  register({
    register: (spec) => {
      specs.push(spec);
    },
  });
  return specs;
}

/**
 * Validate automation templates against registries built from the given
 * contributions plus the automation platform's built-in primitives (the
 * `time.*` / `numeric_state` triggers and the `log` / `notify_user` /
 * `ai_analyze` actions). Runs the SAME normalization (`templateRegistry`) and
 * validation (`validateTemplates`) the backend runs at boot.
 *
 * A contributing plugin calls this from its own test with its own triggers and
 * actions; a template that references another plugin's ids lands in
 * `unavailable` when that plugin is not passed (exactly like an instance
 * without it). `scripts/automation-templates.test.ts` runs it over EVERY
 * plugin of the repository, so cross-plugin templates are covered too.
 */
export async function validateTemplateContributions({
  templates,
  contributions,
}: {
  templates: ReadonlyArray<{
    pluginId: string;
    template: AutomationTemplateInput;
  }>;
  contributions: ReadonlyArray<TemplateHarnessContribution>;
}): Promise<TemplateValidationResult> {
  const triggerRegistry = createTriggerRegistry();
  const actionRegistry = createActionRegistry();
  const outcomeRegistry = createOutcomeRegistry();
  const targetRegistry = createTargetProviderRegistry();
  // Artifact types come from the actions' own `produces` / `consumes`
  // definitions (what each plugin registers next to them), so a template's
  // `find_artifact.type` resolves exactly when its producer is installed.
  const artifactTypes = createArtifactTypeRegistry();
  const registerArtifactTypesOf = (
    action: DefinedAction,
    metadata: PluginMetadata,
  ): void => {
    for (const type of [action.produces, ...(action.consumes ?? [])]) {
      if (type && !artifactTypes.hasArtifactType(`${metadata.pluginId}.${type.id}`)) {
        artifactTypes.register(type, metadata);
      }
    }
  };
  artifactTypes.register(notifyUserArtifactType, AUTOMATION_PLUGIN);
  artifactTypes.register(aiAnalysisArtifactType, AUTOMATION_PLUGIN);
  artifactTypes.register(problemArtifactType, AUTOMATION_PLUGIN);

  registerBuiltinTriggers({
    // The trigger `setup` (the only consumer) never runs in validation.
    queueManager: {} as never,
    pluginMetadata: AUTOMATION_PLUGIN,
    registerTrigger: (trigger, metadata) => {
      triggerRegistry.register(trigger, metadata);
    },
  });
  // Validation never executes a step, so the problem actions get an inert handle.
  const problemDeps = {
    handle: {
      report: () => Promise.reject(new Error("not available in template validation")),
      findActive: () => Promise.resolve(null),
    },
    loadAutomationName: () => Promise.resolve(null),
  };
  for (const action of [
    logAction,
    notifyUserAction,
    aiAnalyzeAction,
    createOpenProblemAction(problemDeps),
    createCloseProblemAction(problemDeps),
  ]) {
    actionRegistry.register(action, AUTOMATION_PLUGIN);
  }

  for (const contribution of contributions) {
    const metadata: PluginMetadata = testPluginMetadata({ pluginId: contribution.pluginId });
    for (const trigger of contribution.triggers ?? []) {
      triggerRegistry.register(trigger, metadata);
    }
    for (const spec of contribution.entityTriggers ?? []) {
      triggerRegistry.register(toTriggerDefinition(spec), metadata);
    }
    for (const action of contribution.actions ?? []) {
      actionRegistry.register(action, metadata);
      registerArtifactTypesOf(action, metadata);
    }
    for (const outcome of contribution.outcomes ?? []) {
      outcomeRegistry.register(outcome, metadata);
    }
    for (const provider of contribution.targetProviders ?? []) {
      targetRegistry.register(provider, metadata);
    }
  }
  // Outcomes compile into entity-driven triggers, as at boot (the entity
  // kind check needs the entity registry, which validation does not use).
  compileOutcomes({
    outcomes: outcomeRegistry.getOutcomes(),
    triggerRegistry,
    changeDerivers: createChangeDeriverRegistry(),
    logger: silentLogger,
  });

  const templateRegistry = createAutomationTemplateRegistry();
  for (const { pluginId, template } of templates) {
    templateRegistry.register(template, testPluginMetadata({ pluginId }));
  }

  return validateTemplates({
    templates: templateRegistry.list(),
    triggerRegistry,
    actionRegistry,
    artifactTypes,
    outcomes: { outcomes: outcomeRegistry, targets: targetRegistry },
  });
}
