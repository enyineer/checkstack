import React from "react";
import { THIN_SPACE } from "../formatting/spacing";

/**
 * Renders a short value ("9 s", "04:21 PM") with a narrow gap between its
 * parts, also inside a monospace face.
 *
 * A monospace font gives every space a full cell, and most mono faces have no
 * thin-space glyph, so replacing the space with U+2009 alone still renders a
 * wide (fallback) gap. Here each gap is a thin space set in the proportional
 * UI font, where it really is narrow. The text content stays the value with
 * thin spaces, so copying and screen readers read "9 s".
 */
export const TightText: React.FC<{ text: string; className?: string }> = ({
  text,
  className,
}) => {
  const parts = text.split(/\s+/).filter((part) => part.length > 0);
  return (
    <span className={className}>
      {parts.map((part, index) => (
        <React.Fragment key={index}>
          {index > 0 && <span className="font-sans">{THIN_SPACE}</span>}
          {part}
        </React.Fragment>
      ))}
    </span>
  );
};
