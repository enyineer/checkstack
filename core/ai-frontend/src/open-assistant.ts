import React from "react";
import { useSearchParams } from "react-router";
import {
  openAssistantParams,
  queueAssistantRequest,
  type AssistantRequest,
} from "./lib/assistant-request";

export type { AssistantRequest, AssistantContextBlock } from "./lib/assistant-request";

/**
 * Returns a function that opens the Assistant right-hand panel with the
 * composer pre-filled from `prompt` (plus optional labelled context blocks,
 * e.g. the current draft as YAML). The user reviews and sends it; nothing is
 * sent automatically. Works whether the panel is closed or already open.
 */
export function useOpenAssistant(): (request: AssistantRequest) => void {
  const [, setSearchParams] = useSearchParams();
  return React.useCallback(
    (request: AssistantRequest) => {
      queueAssistantRequest(request);
      setSearchParams((prev) => openAssistantParams({ params: prev }));
    },
    [setSearchParams],
  );
}
