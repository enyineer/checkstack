import { pluginMetadata } from "./plugin-metadata";
import { createSlot } from "@checkstack/frontend-api";
import type { Text } from "@checkstack/common";

/** Observed `service.name` values from a stream, used only to SUGGEST systems to link. */
export interface StreamSystemLinksSuggestions {
  /** Distinct `service.name` values observed on the stream. */
  serviceNames: string[];
  /** True while the stream plugin is still loading its observed service names. */
  loading?: boolean;
}

/**
 * Context of {@link StreamSystemLinksSlot}: everything the "Linked systems"
 * settings section of a stream needs. The stream plugin owns the data and the
 * gated mutation; the filler owns the system picker and the draft/dirty/save
 * shell. Pass a memoized object: ExtensionSlot bails out on shallow equality.
 */
export interface StreamSystemLinksSlotContext {
  /**
   * Seed-once discriminator (the stream id). The filler seeds its draft from
   * `savedSystemIds` once per key. Load the links query with `gcTime: 0` so a
   * stale-while-revalidate entry cannot race the one-shot seed.
   */
  streamKey: string;
  /** The stream's saved linked system ids, `undefined` while loading. */
  savedSystemIds: string[] | undefined;
  /** Persist the new full link set (the plugin's gated `setSystemLinks`). */
  onSave: (systemIds: string[]) => void;
  /** True while the plugin's save mutation is in flight. */
  saving: boolean;
  /** The mutation's `allowed` verdict; false renders the section read-only. */
  canManage: boolean;
  /** Observed service names feeding the suggestion chips. */
  suggestions?: StreamSystemLinksSuggestions;
  /**
   * The caller holds the stream plugin's global manage rule (may link any
   * readable system); otherwise the picker offers only manageable systems.
   */
  allowAnyReadable?: boolean;
  /** The stream's qualified resource type (e.g. `logstream.stream`), for the access notes. */
  accessResourceType?: string;
  /** Section title. Defaults to "Linked systems". */
  title?: Text;
  /** Plugin-specific wording for what the links mean. */
  description: Text;
}

/**
 * The "Linked systems" section of a stream's Settings tab (log, metric and
 * trace streams). Telemetry owns the contract; the catalog plugin fills it with
 * its system picker, so the stream plugins never import another domain
 * frontend.
 *
 * @example
 * <ExtensionSlot
 *   slot={StreamSystemLinksSlot}
 *   context={{
 *     streamKey: id,
 *     savedSystemIds: [systemId],
 *     onSave: () => {},
 *     saving: false,
 *     canManage: true,
 *     description: "Systems whose pages show this stream.",
 *   }}
 * />
 */
export const StreamSystemLinksSlot = createSlot<StreamSystemLinksSlotContext>({ plugin: pluginMetadata, id: "stream-system-links" });
