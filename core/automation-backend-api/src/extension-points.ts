import { pluginMetadata } from "@checkstack/automation-common";
import {
  createExtensionPoint,
  createServiceRef,
} from "@checkstack/backend-api";
import type { Text } from "@checkstack/common";
import type {
  AutomationTemplateInput,
  TargetMembershipChanged,
} from "@checkstack/automation-common";
import type {
  ArtifactTypeDefinition,
  DefinedAction,
  DefinedTrigger,
} from "./action-types";
import type { AutomationTargetProvider } from "./outcomes/outcome-types";
import type { DefinedOutcome } from "./outcomes/define-outcome";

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
  createExtensionPoint<AutomationTriggerExtensionPoint>({
    plugin: pluginMetadata,
    id: "trigger",
    contributions: { register: { ids: "local", boundedConfigs: ["config"] } },
    description: "Register an automation trigger, an entry point that fires automations when its underlying event arrives.",
    since: "1.0.0",
  });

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
  createExtensionPoint<AutomationActionExtensionPoint>({
    plugin: pluginMetadata,
    id: "action",
    contributions: { register: { ids: "local", boundedConfigs: ["config"] } },
    description: "Register an automation action, callable work the automation editor offers to operators.",
    since: "1.0.0",
  });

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
  createExtensionPoint<AutomationArtifactTypeExtensionPoint>({
    plugin: pluginMetadata,
    id: "artifactType",
    contributions: { register: { ids: "local" } },
    description: "Register an artifact type, a typed payload that automation actions produce and consume.",
    since: "1.0.0",
  });

/** One argument of a template filter, for the editor's autocomplete. */
export interface FilterArgument {
  name: string;
  description?: Text;
  /** Omit the argument at the call site. Defaults to false. */
  optional?: boolean;
}

/**
 * A plugin-contributed template filter. The filter MUST be pure and
 * synchronous (no I/O, no async, no DB): the template engine evaluates it
 * inline during condition and value rendering.
 *
 * Its id is qualified on registration (`<pluginId>.<id>`), and templates write
 * the qualified name: `{{ value | my-plugin.older_than(1000) }}`. Stored
 * automations name the filter by that qualified id, so two plugins can never
 * collide and a rename needs an `aliases` entry.
 */
export interface FilterDefinition {
  /** Local id, e.g. `older_than`; the registry qualifies it with the plugin id. */
  id: string;
  /** Sentence-case name for the editor's catalogue. */
  label: Text;
  /** The pure transform. */
  filter(args: { value: unknown; args: readonly unknown[] }): unknown;
  /** One-line description for the autocomplete catalogue. */
  description?: Text;
  /** Documented arguments after the piped value. */
  args?: readonly FilterArgument[];
  /** What the filter returns, e.g. `boolean`, `string`. Documentation only. */
  returns?: string;
  /** Example call, e.g. `value | my-plugin.older_than(1000)`. */
  example?: string;
  /** Open grouping label for the catalogue (`"time"`, `"text"`). */
  category?: string;
  /** Former local ids that still resolve to this filter. */
  aliases?: readonly string[];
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
  createExtensionPoint<AutomationFilterExtensionPoint>({
    plugin: pluginMetadata,
    id: "filter",
    contributions: { register: { ids: "local" } },
    description: "Register a pure template filter usable in automation templates and conditions.",
    since: "1.0.0",
  });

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
  createExtensionPoint<AutomationTemplateExtensionPoint>({
    plugin: pluginMetadata,
    id: "template",
    contributions: { register: { ids: "local" } },
    description: "Register a curated example-automation template operators can start from.",
    since: "1.0.0",
  });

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
  createExtensionPoint<AutomationOutcomeExtensionPoint>({
    plugin: pluginMetadata,
    id: "outcome",
    contributions: { register: { ids: "local" } },
    description: "Register an outcome trigger / condition over a target of systems.",
    since: "1.0.0",
  });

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
  createExtensionPoint<AutomationTargetProviderExtensionPoint>({
    plugin: pluginMetadata,
    id: "targetProvider",
    contributions: { register: { ids: "given", idAt: "dimension" }, membershipChanged: "call" },
    description: "Register the provider of one automation target dimension.",
    since: "1.0.0",
  });

// ─── Service refs ─────────────────────────────────────────────────────────

/** One trigger declaration of an enabled automation. */
export interface EnabledTriggerConfig {
  automationId: string;
  /** The trigger's operator-assigned id, when set. */
  triggerId?: string;
  /** Fully qualified trigger event id (e.g. `integration-jira.issue_created`). */
  event: string;
  /** The raw stored trigger config - parse it with the trigger's own schema. */
  config: Record<string, unknown> | undefined;
}

export interface AutomationTriggerConfigReader {
  /**
   * Every trigger declaration of an enabled automation whose `event` is one of
   * `eventIds`.
   */
  listEnabledTriggerConfigs(args: {
    eventIds: ReadonlyArray<string>;
  }): Promise<EnabledTriggerConfig[]>;
}

/**
 * Read-only access to the trigger declarations of ENABLED automations,
 * filtered by trigger event id. Lets a plugin-owned polling trigger derive
 * what it must watch (e.g. which Jira projects) from the automations that
 * actually reference it. Reads the shared `automations` table on every call,
 * so it is consistent across pods.
 */
export const automationTriggerConfigsRef =
  createServiceRef<AutomationTriggerConfigReader>({ plugin: pluginMetadata, id: "triggerConfigs" });
