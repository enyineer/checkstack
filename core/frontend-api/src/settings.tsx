import React, { createContext, useContext, useSyncExternalStore } from "react";
import type {
  ContributedSettingsSection,
  SettingsPageDescriptor,
} from "@checkstack/common";
import { getLazyContribution } from "./components/LazyContribution";
import { createSlot } from "./slots";

/**
 * Frontend half of the settings model (the descriptors themselves live in
 * `@checkstack/common`, see `settings.ts` there).
 *
 * A settings page is an ordinary plugin route mounted at `/settings/<page>`
 * (its IA placement, legacy redirects and route guard stay on the route). The
 * plugin ALSO registers the page's descriptor here, so the settings shell
 * (`@checkstack/settings-frontend`) can build the section nav, search, section
 * tabs and the access gate from ONE definition shared with the palette and
 * `command.findSettings`.
 */

/**
 * How a page shows its sections:
 *  - `"tabs"`: one section at a time, switched by section tabs; each section
 *    has its own URL `/settings/<page>/<section>`;
 *  - `"stack"`: every visible section is a card on one page; a section URL
 *    scrolls to its card.
 */
export type SettingsSectionLayout = "tabs" | "stack";

/** A settings page a plugin owns. */
export interface SettingsPageRegistration {
  descriptor: SettingsPageDescriptor;
  /** Default `"stack"`. */
  sectionLayout?: SettingsSectionLayout;
}

/** A section a plugin contributes to ANOTHER plugin's settings page. */
export interface SettingsSectionRegistration {
  contribution: ContributedSettingsSection;
  /**
   * Lazy section body, rendered by the host page through
   * {@link SettingsContributedSections}. Omit it when the contributor
   * registers its OWN route at `/settings/<page>/<section>` instead (a
   * contributed tab with its own page, e.g. the log stream list on the
   * Telemetry page).
   */
  load?: () => Promise<{ default: React.ComponentType }>;
}

/** `FrontendPlugin.settings`. */
export interface FrontendSettingsRegistrations {
  pages?: SettingsPageRegistration[];
  sections?: SettingsSectionRegistration[];
}

/** Everything registered, flattened over plugins. */
export interface RegisteredSettings {
  pages: readonly SettingsPageRegistration[];
  sections: readonly SettingsSectionRegistration[];
}

/** A visible section of the current settings page, as the shell resolved it. */
export interface SettingsSectionView {
  id: string;
  label: string;
  description?: string;
  /** Deep link `/settings/<page>/<section>`. */
  href: string;
}

/**
 * The current settings page as the shell resolved it for THIS caller: the
 * descriptor's copy, the sections the caller may see and the active one.
 */
export interface SettingsPageView {
  pageId: string;
  title: string;
  description: string;
  layout: SettingsSectionLayout;
  /** Visible sections in display order (never empty inside a page). */
  sections: readonly SettingsSectionView[];
  /**
   * The section the URL selects (`/settings/<page>/<section>`); for a tabs
   * page without a section segment, the first visible section.
   */
  activeSectionId: string | undefined;
  /**
   * The URL names a sub-route of the page (`/settings/plugins/install`), not
   * a section. The sub-route's own title and description win over the
   * page's, so it does not read as its parent page.
   */
  subRoute?: boolean;
}

/**
 * Provided by the settings shell around a settings page. Undefined outside
 * the shell (e.g. a page rendered in a test without it).
 */
export const SettingsPageContext = createContext<SettingsPageView | undefined>(
  undefined,
);

/** The current settings page, or undefined outside the settings shell. */
export function useSettingsPage(): SettingsPageView | undefined {
  return useContext(SettingsPageContext);
}

/**
 * PURE: should a page render the body of `sectionId` now? Visible sections
 * only; on a tabs page only the active one. Outside the shell (no view) every
 * section renders, so a page still works on its own.
 */
export function isSettingsSectionShown({
  view,
  sectionId,
}: {
  view: SettingsPageView | undefined;
  sectionId: string;
}): boolean {
  if (view === undefined) return true;
  if (!view.sections.some((section) => section.id === sectionId)) return false;
  return view.layout === "stack" || view.activeSectionId === sectionId;
}

/** Hook form of {@link isSettingsSectionShown} for the current page. */
export function useSettingsSectionShown(sectionId: string): boolean {
  return isSettingsSectionShown({ view: useSettingsPage(), sectionId });
}

/**
 * The settings shell: ONE filler (contributed by `@checkstack/settings-frontend`)
 * wraps every page under `/settings` with the section nav, search and page
 * gate. Without a filler the app renders settings pages bare.
 */
export const SettingsShellSlot = createSlot<{ children: React.ReactNode }>(
  "core.settings.shell",
);

interface SettingsRegistrySource {
  subscribe(listener: () => void): () => void;
  getSettings(): RegisteredSettings;
}

let registrySource: SettingsRegistrySource | undefined;

/** Wired by the plugin registry at module load (avoids an import cycle). */
export function setSettingsRegistrySource(source: SettingsRegistrySource): void {
  registrySource = source;
}

const EMPTY_SETTINGS: RegisteredSettings = { pages: [], sections: [] };
function noopUnsubscribe(): void {}
const noopSubscribe = () => noopUnsubscribe;

/** Every registered settings page and contributed section (reactive). */
export function useRegisteredSettings(): RegisteredSettings {
  return useSyncExternalStore(
    registrySource?.subscribe.bind(registrySource) ?? noopSubscribe,
    () => registrySource?.getSettings() ?? EMPTY_SETTINGS,
  );
}

/**
 * Renders the sections OTHER plugins contribute to `pageId` that carry a lazy
 * body (`SettingsSectionRegistration.load`), in the shell's order and only
 * when shown (visible; on a tabs page, active). Host pages place it where
 * contributed sections belong.
 */
export function SettingsContributedSections({
  pageId,
}: {
  pageId: string;
}): React.ReactElement {
  const view = useSettingsPage();
  const { sections } = useRegisteredSettings();
  const order = new Map(
    (view?.sections ?? []).map((section, index) => [section.id, index]),
  );
  const shown = sections
    .filter(
      (registration) =>
        registration.contribution.pageId === pageId &&
        registration.load !== undefined &&
        isSettingsSectionShown({
          view,
          sectionId: registration.contribution.section.id,
        }),
    )
    .toSorted(
      (a, b) =>
        (order.get(a.contribution.section.id) ?? 0) -
        (order.get(b.contribution.section.id) ?? 0),
    );
  return (
    <>
      {shown.map((registration) => {
        const id = `settings:${registration.contribution.pageId}/${registration.contribution.section.id}`;
        const Body = getLazyContribution({
          id,
          load: registration.load as () => Promise<{
            default: React.ComponentType<Record<string, unknown>>;
          }>,
        });
        return <Body key={id} />;
      })}
    </>
  );
}
