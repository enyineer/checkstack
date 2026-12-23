import type React from "react";

/** Height of a {@link PanelNote}, for panels that lay out in px. */
export const PANEL_NOTE_PX = 18;

/** One line under a panel's content, e.g. "9 of 14 shown". */
export const PanelNote: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p
    className="shrink-0 truncate px-1 text-xs leading-none text-muted-foreground"
    style={{ height: PANEL_NOTE_PX, paddingTop: 4 }}
  >
    {children}
  </p>
);
