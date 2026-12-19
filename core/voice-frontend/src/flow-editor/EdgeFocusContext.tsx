import React from "react";

/** The connection the pointer or selection is on: the cards light up its two ends. */
export interface FocusedEdge {
  sourceId: string;
  port: string;
  targetId: string;
}

export const EdgeFocusContext = React.createContext<FocusedEdge | undefined>(
  undefined,
);

export function useFocusedEdge(): FocusedEdge | undefined {
  return React.useContext(EdgeFocusContext);
}
