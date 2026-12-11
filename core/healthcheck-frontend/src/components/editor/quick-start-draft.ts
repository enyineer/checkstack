/**
 * The draft the quick start dialog hands to the create page. The quick start
 * navigates to `healthcheckRoutes.routes.create` with router state
 * `{ quickStartDraft }`; the create page seeds its editor from it.
 */
export interface QuickStartDraft {
  strategyId: string;
  /** The strategy template the user started from, if any. */
  templateId?: string;
  name?: string;
  /** Strategy config (values the user entered, merged over the template's). */
  config: Record<string, unknown>;
  /** Check items (collectors) with their config. */
  collectors: Array<{ collectorId: string; config: Record<string, unknown> }>;
  /** A system to assign the new check to. */
  systemId?: string;
}

/** Router state shape carrying a {@link QuickStartDraft}. */
export interface QuickStartRouterState {
  quickStartDraft: QuickStartDraft;
}
