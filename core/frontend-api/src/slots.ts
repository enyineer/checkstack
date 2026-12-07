import type React from "react";
import type { StatusKind } from "@checkstack/common";

/**
 * A type-safe slot definition that can be exported from plugin common packages.
 *
 * @typeParam TContext  - Props passed to every extension component at render time.
 * @typeParam TMetadata - Static descriptor each extension declares at registration time
 *                        (e.g. label, icon, ordering, access rules). Use `undefined`
 *                        (the default) when the slot just renders components without
 *                        per-extension metadata.
 */
export interface SlotDefinition<TContext = undefined, TMetadata = undefined> {
  /** Unique slot identifier, recommended format: "plugin-name.area.purpose" */
  readonly id: string;
  /** Phantom type for context type inference - do not use directly */
  readonly _contextType?: TContext;
  /** Phantom type for metadata type inference - do not use directly */
  readonly _metadataType?: TMetadata;
}

/**
 * Creates a type-safe slot definition that can be exported from any package.
 *
 * @example
 * // Render-only slot (no metadata)
 * export const SystemDetailsSlot = createSlot<{ systemId: string }>(
 *   "catalog.system.details"
 * );
 *
 * @example
 * // Slot whose extensions declare metadata at registration time
 * interface InfrastructureTabMetadata {
 *   label: string;
 *   icon: React.ComponentType<{ className?: string }>;
 *   readAccess: AccessRule;
 *   manageAccess: AccessRule;
 *   order?: number;
 * }
 * export const InfrastructureTabsSlot = createSlot<
 *   { canUpdate: boolean },
 *   InfrastructureTabMetadata
 * >("infrastructure.tabs");
 */
export function createSlot<TContext = undefined, TMetadata = undefined>(
  id: string
): SlotDefinition<TContext, TMetadata> {
  return { id } as SlotDefinition<TContext, TMetadata>;
}

/**
 * Core layout slots - no context required
 *
 * `DashboardSlot` extensions declare a `priority` in their metadata; the slot
 * renders them sorted ascending (lower = first). Unspecified priority
 * defaults to 0. This lets plugins position their dashboard contributions
 * relative to the platform-owned sections without a fixed slot per position.
 */
export const DashboardSlot = createSlot<undefined, DashboardSectionMetadata>(
  "dashboard",
);

/**
 * Metadata of a {@link DashboardSlot} section. Besides its position, a section
 * may describe itself so it can be offered as a **widget** on configurable
 * (home) dashboards: `title` and `description` label it in the widget picker,
 * `icon` decorates the picker tile, and `defaultSize` is its initial grid size
 * (24 columns wide, 30px rows). Every field is optional; a section without a
 * title is still placeable, labelled by its extension id.
 */
export interface DashboardSectionMetadata {
  priority?: number;
  title?: string;
  description?: string;
  icon?: React.ComponentType<{ className?: string }>;
  defaultSize?: { w: number; h: number };
}

/**
 * Replaces the platform's home page (`/`). When a plugin fills this slot, the
 * FIRST registered extension renders the home route instead of the stacked
 * {@link DashboardSlot} sections - e.g. the dashboards plugin renders a
 * configurable home dashboard composed of those same sections. With no
 * filler, `/` keeps rendering the sections in priority order.
 */
export const HomePageSlot = createSlot("core.home-page");

/**
 * Context for {@link AppStatusSlot}: a filler reports the worst status it
 * knows about (or `undefined` when it has nothing to say / cannot see
 * anything), keyed by its own source id so several fillers can contribute.
 */
export interface AppStatusSlotContext {
  reportStatus: (sourceId: string, status?: StatusKind) => void;
}

/**
 * Headless slot mounted ONCE by the app shell. Domain plugins fill it with a
 * component that renders nothing and reports "the worst status across what
 * this user can see"; the shell combines the reports with `worstStatus` and
 * drives the live favicon from them. The shell stays ignorant of which
 * domains contribute (dependency direction: the platform defines the slot,
 * the owning plugin supplies the data).
 */
export const AppStatusSlot = createSlot<AppStatusSlotContext>(
  "core.layout.app-status",
);

export const NavbarLeftSlot = createSlot("core.layout.navbar.left");
export const NavbarCenterSlot = createSlot("core.layout.navbar.center");
export const NavbarRightSlot = createSlot("core.layout.navbar.right");

/**
 * Context for user menu item slots.
 * Provides the user's access rules array and authentication info for synchronous checks.
 */
export interface UserMenuItemsContext {
  accessRules: string[];
  hasCredentialAccount: boolean;
}

/**
 * Metadata for user-menu extensions. `priority` orders them ascending (lower
 * first); extensions that omit it default to 0 and keep their registration
 * order. Declare it whenever an extension's position must not depend on plugin
 * load order - e.g. the Help section pins itself above the appearance toggles
 * and About, and Logout pins itself last.
 */
export interface UserMenuItemsMetadata {
  priority?: number;
}

/**
 * The user menu's single item slot, rendered below the profile header and its
 * divider. There is deliberately only ONE: an earlier design had this slot plus
 * a `UserMenuItemsBottomSlot` for a second, divider-separated section, but the
 * top slot was never rendered by anything and every real contribution landed in
 * the bottom one. Order within the menu is expressed by `priority`, not by
 * choosing between two slots.
 */
export const UserMenuItemsSlot = createSlot<
  UserMenuItemsContext,
  UserMenuItemsMetadata
>("core.layout.navbar.user-menu.items");
