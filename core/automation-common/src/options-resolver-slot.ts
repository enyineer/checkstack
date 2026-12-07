import { createSlot, type RpcApi } from "@checkstack/frontend-api";

/**
 * One option of a contributed automation-editor dropdown. Structurally the
 * same as `@checkstack/ui`'s `ResolverOption` (kept local so this common
 * package does not depend on the UI kit).
 */
export interface AutomationResolverOption {
  value: string;
  label: string;
  description?: string;
}

/**
 * Resolves the options of one `x-options-resolver` field, given the current
 * values of the form it is in (for cascading pickers).
 */
export type AutomationOptionsResolver = (
  formValues: Record<string, unknown>,
) => Promise<AutomationResolverOption[]>;

/** Generic context the automation editor hands a contributed factory. */
export interface AutomationOptionsResolverContext {
  /**
   * The generic RPC api. A contributor scopes it to its own plugin with
   * `rpcApi.forPlugin(MyApi)` and calls its own list procedures (as the
   * signed-in user, so the picker only offers what they may read).
   */
  rpcApi: RpcApi;
}

/** Slot metadata: named resolvers a domain plugin contributes. */
export interface AutomationOptionsResolverMetadata {
  /**
   * Builds the `x-options-resolver`-name -> resolver map. Names are global
   * and owned by the contributing plugin (e.g. `catalog.systems`); action and
   * trigger config schemas reference them by name.
   */
  buildResolvers: (
    ctx: AutomationOptionsResolverContext,
  ) => Record<string, AutomationOptionsResolver>;
}

/**
 * Contribution point for automation-editor dropdowns over DOMAIN entities.
 *
 * An action / trigger config field that holds the id of a system, incident,
 * user, ... declares `"x-options-resolver": "<owner>.<things>"`; the plugin
 * that owns those entities contributes the resolver here, so the field renders
 * as a picker (with a template fallback) instead of a raw id input. The
 * automation editor DEFINES the point and stays ignorant of every domain; the
 * owning plugin SUPPLIES the resolver - the same inversion as the health-check
 * editor's `HealthCheckConfigOptionsResolverSlot`. The extension's `component`
 * is never rendered; contributors pass `component: () => null`.
 */
export const AutomationOptionsResolverSlot = createSlot<
  undefined,
  AutomationOptionsResolverMetadata
>("automation.editor.options-resolvers");

/**
 * Platform-owned `x-options-resolver` name the automation editor uses for the
 * `state` condition's `entity` picker (the id of the entity whose live health
 * state the condition reads). The automation editor only looks this name up
 * in the {@link AutomationOptionsResolverSlot} contributions; the plugin that
 * owns those entities (the catalog, for systems) contributes a resolver under
 * it. With no contribution the picker falls back to manual id entry.
 */
export const AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER =
  "automation.state-entities";
