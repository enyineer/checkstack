import { pluginMetadata } from "@checkstack/triage-common";
import {
  createSingleOwnerExtensionPoint,
  type AuthUser,
} from "@checkstack/backend-api";

/** Display data for one system. */
export interface TriageSystemDescription {
  id: string;
  name: string;
  /** Resolved route to the system page. */
  href: string | null;
  ownerTeam: { id: string; name: string } | null;
  /**
   * `owner` when `ownerTeam` owns the system, `editor` when no team owns it
   * and `ownerTeam` is an editor team instead. Absent means `owner`.
   */
  ownerSource?: "owner" | "editor" | null;
}

/** Names, links and owners of systems; contributed by the catalog. */
export interface TriageSystemDirectory {
  /**
   * Path of the page that lists systems and can filter them by coverage gap
   * (`?coverage=<gapId>&scope=...`). Triage builds every coverage-gap link
   * from it, so contributors name no route. Without it a gap has no link.
   */
  systemsListHref?: string;
  describeSystems(args: {
    systemIds: string[];
  }): Promise<TriageSystemDescription[]>;
  /** How many systems the principal can read (for the "N systems are up" line). */
  countReadableSystems?(args: { principal: AuthUser }): Promise<number | null>;
  /**
   * Ids of every system the principal can read (the wall's "All" scope and the
   * wall-link create gate), or `null` when the principal cannot read systems.
   */
  listReadableSystemIds?(args: {
    principal: AuthUser;
  }): Promise<string[] | null>;
  /**
   * Ids of the systems that exist in `environmentId`: those assigned to it plus
   * systems assigned to no environment (they apply everywhere, like an
   * environment-less issue). Lets the "My tasks" strip honor the top-bar
   * environment. Leave unset when the directory has no environments.
   */
  listSystemIdsInEnvironment?(args: {
    environmentId: string;
  }): Promise<string[]>;
  /**
   * Whether the environment still exists. A wall link limited to a deleted one
   * says so instead of showing an all-clear. Leave unset when the directory has
   * no environments.
   */
  environmentExists?(args: { environmentId: string }): Promise<boolean>;
  /** Systems the given teams own or edit (a wall link's frozen team scope). */
  listSystemIdsForTeams?(args: { teamIds: string[] }): Promise<string[]>;
  /**
   * Search the NAMES of the given systems (case-insensitive substring, sorted
   * by name), one page at a time. Lets the wall-link picker page through a
   * large catalog without describing every system.
   */
  searchSystemNames?(args: {
    systemIds: string[];
    query: string;
    limit: number;
    offset: number;
  }): Promise<{ systems: Array<{ id: string; name: string }>; total: number }>;
}

export interface TriageSystemDirectoryExtensionPoint {
  register(directory: TriageSystemDirectory): void;
}

/**
 * Supply the system directory (names, owners, readable systems). SINGLE
 * OWNER: one plugin per instance, a second contributor fails its boot naming
 * both plugins. A deleted system is announced by the catalog's
 * `coreHooks.resourceDeleted`, not by the directory.
 */
export const triageSystemDirectoryExtensionPoint =
  createSingleOwnerExtensionPoint<TriageSystemDirectoryExtensionPoint>({
    plugin: pluginMetadata,
    id: "systemDirectory",
    contributions: { register: "call" },
    description: "Supply the system directory (names, owners, readable systems).",
    since: "1.0.0",
  });
