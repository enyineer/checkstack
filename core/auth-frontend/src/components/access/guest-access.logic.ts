import type {
  CapabilityCatalog,
  RoleDto,
} from "@checkstack/auth-common";
import { effectiveOf } from "./capability-matrix.logic";
import { catalogEntryIndex } from "../../lib/capability-registry";

type GuestPreset = CapabilityCatalog["guestPresets"][number];

/** How the Anonymous role's current capabilities relate to the guest presets. */
export type GuestState =
  | { kind: "none" }
  | { kind: "preset"; preset: GuestPreset }
  | { kind: "custom" };

function sameSet({
  a,
  b,
}: {
  a: ReadonlySet<string>;
  b: ReadonlySet<string>;
}): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}

/** Capabilities a guest preset grants once `requires` are included. */
export function guestPresetCapabilities({
  preset,
  catalog,
}: {
  preset: GuestPreset;
  catalog: CapabilityCatalog;
}): Set<string> {
  return effectiveOf({ selected: preset.capabilityIds, catalog });
}

/**
 * Which guest preset the Anonymous role matches exactly, if any. `none` when the
 * role holds nothing; `custom` when it holds something no preset describes (a
 * hand-picked set, or a preset changed afterwards).
 */
export function matchGuestPreset({
  catalog,
  role,
}: {
  catalog: CapabilityCatalog;
  role: Pick<RoleDto, "capabilities"> | undefined;
}): GuestState {
  const effective = new Set(role?.capabilities.effective);
  if (effective.size === 0) return { kind: "none" };
  for (const preset of catalog.guestPresets) {
    if (sameSet({ a: effective, b: guestPresetCapabilities({ preset, catalog }) })) {
      return { kind: "preset", preset };
    }
  }
  return { kind: "custom" };
}

/** The draft that makes the Anonymous role hold exactly a guest preset (plus its kept raw rules). */
export function guestPresetDraft({
  preset,
  role,
}: {
  preset: GuestPreset | undefined;
  role: Pick<RoleDto, "extraRules"> | undefined;
}): {
  basePreset: "none";
  addedCapabilities: string[];
  removedCapabilities: string[];
  extraRules: string[];
} {
  return {
    basePreset: "none",
    addedCapabilities: [...(preset?.capabilityIds ?? [])].toSorted(),
    removedCapabilities: [],
    extraRules: [...(role?.extraRules ?? [])],
  };
}

/** One feature a guest can use, with what exactly. */
export interface GuestArea {
  pluginId: string;
  title: string;
  capabilities: { id: string; title: string; description: string }[];
}

/**
 * What guests can open, as a list of features and the capabilities behind them.
 * It is derived from the Anonymous role's effective capabilities, so it is the
 * honest answer to "what can people see without signing in?".
 */
export function buildGuestAreas({
  catalog,
  effectiveIds,
}: {
  catalog: CapabilityCatalog;
  effectiveIds: readonly string[];
}): GuestArea[] {
  const wanted = new Set(effectiveIds);
  const index = catalogEntryIndex({ catalog });
  const areas: GuestArea[] = [];
  for (const group of catalog.groups) {
    const capabilities = group.capabilities
      .filter((capability) => wanted.has(capability.id))
      .map((capability) => ({
        id: capability.id,
        title: capability.title,
        description: index.get(capability.id)?.description ?? "",
      }));
    if (capabilities.length > 0) {
      areas.push({ pluginId: group.pluginId, title: group.title, capabilities });
    }
  }
  return areas.toSorted((a, b) => a.title.localeCompare(b.title));
}
