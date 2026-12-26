import React from "react";
import { cn } from "@checkstack/ui";
import { boxStyle } from "../logic/snapshot-pick.logic";
import type { Box } from "../logic/browser-run.logic";

const FALLBACK_VIEWPORT = { width: 1280, height: 720 };

/**
 * A screenshot with one or more elements outlined. Boxes are in the screenshot's
 * CSS pixels and drawn as percentages, so the outline stays on the element when
 * the image scales to fit its container. The image never grows past the page's
 * own width or the container, whichever is smaller.
 */
export const OutlinedScreenshot: React.FC<{
  src: string;
  alt: string;
  /**
   * The page size the boxes are measured in. Screenshots are taken at CSS pixel
   * scale, so when omitted the image's own size is used.
   */
  viewport?: { width: number; height: number };
  outlines?: ReadonlyArray<{ box: Box; tone?: "primary" | "hover" | "danger" }>;
  className?: string;
  children?: React.ReactNode;
}> = ({ src, alt, viewport: given, outlines = [], className, children }) => {
  const [natural, setNatural] = React.useState<{ width: number; height: number }>();
  const viewport = given ?? natural ?? FALLBACK_VIEWPORT;
  return (
  <div
    className={cn("relative w-full overflow-hidden rounded-md border border-border bg-card", className)}
    style={{ aspectRatio: `${viewport.width} / ${viewport.height}`, maxWidth: viewport.width }}
  >
    <img
      src={src}
      alt={alt}
      className="absolute inset-0 h-full w-full object-fill"
      draggable={false}
      onLoad={(event) => {
        const { naturalWidth, naturalHeight } = event.currentTarget;
        if (naturalWidth > 1 && naturalHeight > 1) setNatural({ width: naturalWidth, height: naturalHeight });
      }}
    />
    {outlines.map((outline, index) => (
      <span
        key={index}
        aria-hidden
        data-testid="element-outline"
        className={cn(
          "pointer-events-none absolute rounded-sm border-2",
          outline.tone === "danger"
            ? // ui-kit-allow: tinted-status-fill translucent outline over a screenshot; the image must show through
              "border-status-down bg-status-down/10"
            : outline.tone === "hover"
              ? "border-ring ring-2 ring-card"
              : // ui-kit-allow: tinted-status-fill translucent outline over a screenshot; the image must show through
                "border-status-degraded bg-status-degraded/10",
        )}
        style={boxStyle({ box: outline.box, viewport })}
      />
    ))}
    {children}
  </div>
  );
};
