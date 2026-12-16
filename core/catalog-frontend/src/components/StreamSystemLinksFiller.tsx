import type { SlotContext } from "@checkstack/frontend-api";
import type { StreamSystemLinksSlot } from "@checkstack/telemetry-common";
import { StreamSystemLinksSettingsCard } from "./StreamSystemLinksSettingsCard";

type Props = SlotContext<typeof StreamSystemLinksSlot>;

/**
 * Fills telemetry's `StreamSystemLinksSlot`: the "Linked systems" section of a
 * log, metric or trace stream's Settings tab. The stream plugin supplies the
 * data and the gated save through the slot context; the catalog supplies the
 * system picker and the draft/dirty/save shell, so the stream plugins never
 * import the catalog frontend.
 */
export function StreamSystemLinksFiller(props: Props) {
  return <StreamSystemLinksSettingsCard {...props} />;
}
