import type {
  ActionInput,
  AutomationTemplate,
} from "@checkstack/automation-common";
import type { ActionRegistry } from "./action-registry";
import type { ArtifactTypeRegistry } from "./artifact-type-registry";
import type { TriggerRegistry } from "./trigger-registry";
import { collectDefinitionIssues, type DefinitionIssue } from "./validate-definition";
import type { OutcomeConditionDeps } from "./outcomes/outcome-conditions";

/**
 * Collect every artifact type a `find_artifact` step searches, anywhere in an
 * action tree. A template that finds a type this instance does not register
 * is unavailable, like one using a missing action.
 */
export function collectFoundArtifactTypes(actions: ActionInput[], out: string[]): void {
  for (const action of actions) {
    if ("find_artifact" in action) {
      out.push(action.find_artifact.type);
    } else if ("choose" in action) {
      for (const branch of action.choose) collectFoundArtifactTypes(branch.sequence, out);
      if (action.else) collectFoundArtifactTypes(action.else, out);
    } else if ("parallel" in action) {
      collectFoundArtifactTypes(action.parallel, out);
    } else if ("repeat" in action) {
      collectFoundArtifactTypes(action.repeat.sequence, out);
    } else if ("sequence" in action) {
      collectFoundArtifactTypes(action.sequence, out);
    }
  }
}

/**
 * Collect every provider-action id referenced anywhere in an action tree
 * (descending into choose / parallel / repeat / sequence branches). Control-
 * flow actions carry no registry id, so only `"action" in action` nodes count.
 */
export function collectActionIds(actions: ActionInput[], out: string[]): void {
  for (const action of actions) {
    if ("action" in action) {
      out.push(action.action);
    } else if ("choose" in action) {
      for (const branch of action.choose) collectActionIds(branch.sequence, out);
      if (action.else) collectActionIds(action.else, out);
    } else if ("parallel" in action) {
      collectActionIds(action.parallel, out);
    } else if ("repeat" in action) {
      collectActionIds(action.repeat.sequence, out);
    } else if ("sequence" in action) {
      collectActionIds(action.sequence, out);
    }
  }
}

export interface TemplateValidationResult {
  /** Templates whose every capability is installed and definition validates. */
  valid: AutomationTemplate[];
  /**
   * Templates referencing a trigger/action that is NOT registered (the owning
   * plugin is not installed). Not an error — quietly excluded.
   */
  unavailable: Array<{ template: AutomationTemplate; missing: string[] }>;
  /**
   * Templates whose capabilities are ALL installed but whose definition fails
   * validation: genuine DRIFT (a renamed/removed action config field, a
   * changed artifact-type id, a bad reference). These are logged loudly.
   */
  invalid: Array<{ template: AutomationTemplate; issues: DefinitionIssue[] }>;
}

/**
 * Validate every registered template against the LIVE trigger/action
 * registries. Splits failures into "unavailable" (a referenced capability is
 * not installed → skip silently) and "invalid" (all capabilities present but
 * the definition no longer validates → drift, surface loudly).
 *
 * The connection-id check is intentionally skipped: a template's connection
 * fields are operator-fill placeholders, not real connection ids.
 */
export async function validateTemplates({
  templates,
  triggerRegistry,
  actionRegistry,
  artifactTypes,
  outcomes,
}: {
  templates: AutomationTemplate[];
  triggerRegistry: TriggerRegistry;
  actionRegistry: ActionRegistry;
  /** Artifact types, for the types `find_artifact` steps search. */
  artifactTypes?: Pick<ArtifactTypeRegistry, "getArtifactType">;
  /** Registries for validating outcome conditions (see validate-definition). */
  outcomes?: OutcomeConditionDeps;
}): Promise<TemplateValidationResult> {
  const result: TemplateValidationResult = {
    valid: [],
    unavailable: [],
    invalid: [],
  };

  for (const template of templates) {
    const { definition } = template;
    const actionIds: string[] = [];
    collectActionIds(definition.actions, actionIds);
    const foundTypes: string[] = [];
    collectFoundArtifactTypes(definition.actions, foundTypes);

    const missing = [
      ...definition.triggers
        .map((t) => t.event)
        .filter((event) => !triggerRegistry.hasTrigger(event)),
      ...actionIds.filter((id) => !actionRegistry.hasAction(id)),
      ...foundTypes.filter(
        (type) => artifactTypes !== undefined && !artifactTypes.getArtifactType(type),
      ),
    ];
    if (missing.length > 0) {
      result.unavailable.push({ template, missing: [...new Set(missing)] });
      continue;
    }

    const issues = await collectDefinitionIssues(definition, {
      triggerRegistry,
      actionRegistry,
      artifactTypes,
      outcomes,
    });
    if (issues.length > 0) {
      result.invalid.push({ template, issues });
      continue;
    }

    result.valid.push(template);
  }

  return result;
}
