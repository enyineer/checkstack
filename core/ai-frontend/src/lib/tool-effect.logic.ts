import type { ConfirmCard } from "./stream-parser";

/** What a proposed change does, in words. A new effect does not compile without its words. */
export const TOOL_EFFECT_LABELS: Record<ConfirmCard["effect"], string> = {
  mutate: "Changes data",
  destructive: "Deletes data",
};
