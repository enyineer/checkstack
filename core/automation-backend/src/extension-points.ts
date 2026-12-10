import {
  createExtensionPoint,
  createServiceRef,
} from "@checkstack/backend-api";
import type {
  AutomationTemplateInput,
  TargetMembershipChanged,
} from "@checkstack/automation-common";
import type { Filter } from "@checkstack/template-engine";
import type {
  ArtifactTypeDefinition,
  DefinedAction,
  DefinedTrigger,
} from "./action-types";
import type { ActionRegistry } from "./action-registry";
import type { ArtifactTypeRegistry } from "./artifact-type-registry";
import type { TriggerRegistry } from "./trigger-registry";
import type { ArtifactStore } from "./artifact-store";
import type { AutomationTriggerConfigReader } from "./trigger-config-reader";
import type {
  AutomationTargetProvider,
} from "./outcomes/outcome-types";
import type { OutcomeRegistry } from "./outcomes/outcome-registry";
import type { DefinedOutcome } from "./outcomes/define-outcome";
import type { TargetProviderRegistry } from "./outcomes/target-registry";

/**
 * Extension point for registering automation triggers — entry points that
 * fire automations when their underlying event arrives.
 */
export interface AutomationTriggerExtensionPoint {
  /** Register a trigger built with `defineTrigger`. */
  register(definition: DefinedTrigger): void;
}

/**
 * Register an automation trigger, an entry point that fires automations when
 * its underlying event arrives.
 */
export const automationTriggerExtensionPoint =
  createExtensionPoint<AutomationTriggerExtensionPoint>(
    "automation.trigger",
  );

/**
 * Extension point for registering automation actions — callable work the
 * automation editor exposes to operators.
 */
export interface AutomationActionExtensionPoint {
  /** Register an action built with `defineAction`. */
  register(definition: DefinedAction): void;
}

/**
 * Register an automation action, callable work the automation editor offers
 * to operators.
 */
export const automationActionExtensionPoint =
  createExtensionPoint<AutomationActionExtensionPoint>(
    "automation.action",
  );

/**
 * Extension point for registering artifact types — typed payloads
 * produced and consumed by actions.
 */
export interface AutomationArtifactTypeExtensionPoint {
  register<T>(definition: ArtifactTypeDefinition<T>): void;
}

/**
 * Register an artifact type, a typed payload that automation actions produce
 * and consume.
 */
export const automationArtifactTypeExtensionPoint =
  createExtensionPoint<AutomationArtifactTypeExtensionPoint>(
    "automation.artifactType",
  );

/**
 * A plugin-contributed template filter. Filters MUST be pure and
 * synchronous (no I/O, no async, no DB) — the template engine evaluates
 * them inline during condition/value rendering. `description` and
 * `signature` feed the editor's autocomplete catalogue.
 */
export interface FilterDefinition {
  /** Pipe name, e.g. `older_than`. Used as `{{ value | older_than(...) }}`. */
  name: string;
  /** The pure transform. First arg is the piped value. */
  filter: Filter;
  /** One-line description for the autocomplete catalogue. */
  description?: string;
  /** Human-readable call signature, e.g. `older_than(thresholdMs)`. */
  signature?: string;
}

/**
 * Extension point for registering pure template filters. Lets plugins
 * contribute domain-specific transforms (e.g. a duration or unit helper)
 * without forking the template engine's default registry.
 */
export interface AutomationFilterExtensionPoint {
  register(definition: FilterDefinition): void;
}

/**
 * Register a pure template filter usable in automation templates and
 * conditions.
 */
export const automationFilterExtensionPoint =
  createExtensionPoint<AutomationFilterExtensionPoint>(
    "automation.filter",
  );

/**
 * Extension point for registering curated **example-automation templates** —
 * ready-to-use starting points an operator can pick when creating a new
 * automation. Core and external plugins both contribute here; a contributor
 * supplies an unqualified `id` (and no `ownerPluginId`), both of which are
 * stamped from the registering plugin's metadata.
 *
 * Each template's `definition` references concrete action / trigger / artifact
 * ids, so the backend validates every registered template against the LIVE
 * registries at startup (see `validate-templates.ts`): a template whose
 * dependencies are not installed is quietly skipped, while one that references
 * a drifted action/trigger/artifact interface is logged loudly and withheld.
 */
export interface AutomationTemplateExtensionPoint {
  register(template: AutomationTemplateInput): void;
}

/**
 * Register a curated example-automation template operators can start from.
 */
export const automationTemplateExtensionPoint =
  createExtensionPoint<AutomationTemplateExtensionPoint>(
    "automation.template",
  );

/**
 * Extension point for registering OUTCOMES: purpose-specific triggers (and,
 * for state outcomes, conditions) over a target of systems, e.g. "System
 * becomes unhealthy". A plugin may contribute outcomes over an entity kind it
 * does not own. Outcomes whose `entityKind` is not registered are dropped
 * loudly in `afterPluginsReady`. Ids are qualified with the registering
 * plugin's id and are persisted (rename = alias, never delete).
 */
export interface AutomationOutcomeExtensionPoint {
  /** Register an outcome built with `defineOutcome`. */
  register(outcome: DefinedOutcome): void;
}

/** Register an outcome trigger / condition over a target of systems. */
export const automationOutcomeExtensionPoint =
  createExtensionPoint<AutomationOutcomeExtensionPoint>("automation.outcome");

/**
 * Extension point for registering a TARGET DIMENSION provider (`systems`,
 * `groups`, `environments`, `teams`): search, names, resolution to systems and
 * visibility checks. At most one provider per dimension. The plugin that owns
 * those resources implements them; automation-backend imports none of them.
 */
export interface AutomationTargetProviderExtensionPoint {
  register(provider: AutomationTargetProvider): void;
  /**
   * Report that the systems some ids of a dimension select changed (a system
   * joined / left a group, an environment link changed, a team's grants
   * changed, a system was created / deleted). Call it AFTER the write
   * commits; outcome triggers with behavior `first` / `all` re-evaluate so
   * their latches follow membership. Cluster-wide and evaluated once
   * (work-queue hook). Safe to call before automation is ready: the change is
   * buffered until then.
   */
  membershipChanged(change: TargetMembershipChanged): Promise<void>;
}

/** Register the provider of one automation target dimension. */
export const automationTargetProviderExtensionPoint =
  createExtensionPoint<AutomationTargetProviderExtensionPoint>(
    "automation.targetProvider",
  );

// ─── Service refs ─────────────────────────────────────────────────────────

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
 * Read-only access to the trigger declarations of ENABLED automations,
 * filtered by trigger event id. Lets a plugin-owned polling trigger derive
 * what it must watch (e.g. which Jira projects) from the automations that
 * actually reference it. Reads the shared `automations` table on every call,
 * so it is consistent across pods.
 */
export const automationTriggerConfigsRef =
  createServiceRef<AutomationTriggerConfigReader>(
    "automation.triggerConfigs",
  );

/**
 * Service ref for the artifact store. Cross-plugin code (e.g. an action
 * in `integration-jira-backend` that wants to look up a prior issue
 * artifact) injects this to query / persist artifacts.
 */
export const automationArtifactStoreRef = createServiceRef<ArtifactStore>(
  "automation.artifactStore",
);
