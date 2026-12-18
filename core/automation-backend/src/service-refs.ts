import { createServiceRef } from "@checkstack/backend-api";
import type { ActionRegistry } from "./action-registry";
import type { ArtifactTypeRegistry } from "./artifact-type-registry";
import type { TriggerRegistry } from "./trigger-registry";
import type { ArtifactStore } from "./artifact-store";
import type { OutcomeRegistry } from "./outcomes/outcome-registry";
import type { TargetProviderRegistry } from "./outcomes/target-registry";

/**
 * Read-only view of the trigger / action / artifact-type registries.
 * Other plugins (and the frontend RPC) can inject this to introspect what
 * the automation platform offers.
 */
export interface AutomationRegistries {
  readonly triggers: TriggerRegistry;
  readonly actions: ActionRegistry;
  readonly artifactTypes: ArtifactTypeRegistry;
  /** Registered outcomes (validated against entity kinds after startup). */
  readonly outcomes: OutcomeRegistry;
  /** Registered target-dimension providers. */
  readonly targets: TargetProviderRegistry;
}

export const automationRegistriesRef = createServiceRef<AutomationRegistries>(
  "automation.registries",
);

/**
 * Service ref for the artifact store. Cross-plugin code (e.g. an action
 * in `integration-jira-backend` that wants to look up a prior issue
 * artifact) injects this to query / persist artifacts.
 */
export const automationArtifactStoreRef = createServiceRef<ArtifactStore>(
  "automation.artifactStore",
);
