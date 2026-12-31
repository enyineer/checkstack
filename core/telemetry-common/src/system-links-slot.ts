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
 * settings section of a stream needs. Telemetry owns the draft, which the
 * page's one save bar saves; the filler owns the system picker. Pass a memoized object: ExtensionSlot bails out on shallow equality.
 */
export interface StreamSystemLinksSlotContext {
  streamId: string;
  /** The stored system ids, `undefined` while loading. For the access notes. */
  savedSystemIds: string[] | undefined;
  /** The system ids on screen, not saved yet. */
  systemIds: string[];
  /** The new full set, whenever the reader adds or removes a system. */
  onSystemIdsChange: (systemIds: string[]) => void;
  /** Nothing can be changed now: loading, saving, or not allowed. */
  disabled: boolean;
  /** The caller may change the links; `false` also says who can. */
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
 *     streamId: id,
 *     savedSystemIds: [systemId],
 *     systemIds: [systemId],
 *     onSystemIdsChange: () => {},
 *     disabled: false,
 *     canManage: true,
 *     description: "Systems whose pages show this stream.",
 *   }}
 * />
 */
export const StreamSystemLinksSlot = createSlot<StreamSystemLinksSlotContext>({ plugin: pluginMetadata, id: "stream-system-links" });
