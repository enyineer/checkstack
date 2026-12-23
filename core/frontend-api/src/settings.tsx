import { sharedState } from "@checkstack/common";
import { createRegisteredContext } from "./registered-context";
import { corePlugin } from "@checkstack/common";
import React, { useContext, useSyncExternalStore } from "react";
import type {
  ContributedSettingsSection,
  SettingsPageDescriptor,
} from "@checkstack/common";
import { getLazyContribution } from "./components/LazyContribution";
import { createSlot } from "./slots";
import type { RouteScope } from "./plugin";

/**
 * Frontend half of the settings model (the descriptors themselves live in
 * `@checkstack/common`, see `settings.ts` there).
 *
 * A settings page is declared ONCE: its descriptor (what it is, where it sits,
 * who may open it) plus the lazy loader of its body. The registry SYNTHESIZES
 * its routes from that (`/settings/<id>`, `/settings/<id>/:section`, the IA
 * node, label, order, keywords, icon, gate and legacy paths), and the settings
 * shell (`@checkstack/settings-frontend`) builds the section nav, search,
 * section tabs and the access gate from the same descriptor, shared with the
 * palette and `command.findSettings`. No settings page writes a `RouteSpec`.
 */

/** A lazily loaded page body (named exports: `() => import("./X").then(...)`). */
export type SettingsPageLoader = () => Promise<{
  default: React.ComponentType;
}>;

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
  /** The page body, rendered at `/settings/<id>` and `/settings/<id>/:section`. */
  load: SettingsPageLoader;
  /** Default `"stack"`. */
  sectionLayout?: SettingsSectionLayout;
  /**
   * Body of each section that has its OWN page (`section.route` in the
   * descriptor), by section id.
   */
  sectionLoads?: Readonly<Record<string, SettingsPageLoader>>;
  /** Body of each descriptor sub-route, by its `path`. */
  subRouteLoads?: Readonly<Record<string, SettingsPageLoader>>;
  /** Global scope controls the page's routes show (default environment only). */
  scope?: RouteScope;
}

/** A section a plugin contributes to ANOTHER plugin's settings page. */
export interface SettingsSectionRegistration {
  contribution: ContributedSettingsSection;
  /**
   * Lazy section body. Without `section.route` it renders inside the host page
   * through {@link SettingsContributedSections}; with `section.route` it is the
   * body of the section's OWN page at `/settings/<page>/<section>` (a
   * contributed tab with its own page, e.g. the log stream list on the
   * Telemetry page). Omit it only for a section the host page renders itself.
   */
  load?: SettingsPageLoader;
  scope?: RouteScope;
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
export const SettingsPageContext = createRegisteredContext<SettingsPageView | undefined>(
  "frontend-api.SettingsPageContext",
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
export const SettingsShellSlot = createSlot<{ children: React.ReactNode }>({ plugin: corePlugin, id: "settings.shell" });

interface SettingsRegistrySource {
  subscribe(listener: () => void): () => void;
  getSettings(): RegisteredSettings;
}

const registrySource = sharedState<{ current: SettingsRegistrySource | undefined }>({
  key: "frontend-api.settingsRegistrySource",
  create: () => ({ current: undefined }),
});

/** Wired by the plugin registry at module load (avoids an import cycle). */
export function setSettingsRegistrySource(source: SettingsRegistrySource): void {
  registrySource.current = source;
}

const EMPTY_SETTINGS: RegisteredSettings = { pages: [], sections: [] };
function noopUnsubscribe(): void {}
const noopSubscribe = () => noopUnsubscribe;

/** Every registered settings page and contributed section (reactive). */
export function useRegisteredSettings(): RegisteredSettings {
  return useSyncExternalStore(
    registrySource.current?.subscribe.bind(registrySource.current) ?? noopSubscribe,
    () => registrySource.current?.getSettings() ?? EMPTY_SETTINGS,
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
        registration.contribution.section.route === undefined &&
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
