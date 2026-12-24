import React, { useEffect, useState } from "react";
import { ColorPicker } from "@checkstack/ui";
import { brandHexFromHsl, brandHslFromHex } from "../../utils/brandColorStyle";

/**
 * The brand color as a color picker plus hex text (UX critic M8: it was a
 * raw "226 63% 38%" HSL field). Stored as the schema's HSL triple; the text
 * keeps what the user types until it is a full hex color.
 */
export const BrandColorField: React.FC<{
  id: string;
  hsl: string;
  onChange: (hsl: string) => void;
}> = ({ id, hsl, onChange }) => {
  const [text, setText] = useState(() => brandHexFromHsl({ hsl }));
  // Follow outside changes (the draft loading, a reset) without fighting
  // the user's half-typed hex.
  useEffect(() => {
    setText((current) =>
      brandHslFromHex({ hex: current }) === hsl ? current : brandHexFromHsl({ hsl }),
    );
  }, [hsl]);
  return (
    <ColorPicker
      id={id}
      value={text}
      placeholder="Default"
      onValueChange={(next) => {
        setText(next);
        if (next.trim() === "") {
          onChange("");
          return;
        }
        const parsed = brandHslFromHex({ hex: next });
        if (parsed) onChange(parsed);
      }}
    />
  );
};
