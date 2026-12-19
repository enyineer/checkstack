import React, { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "../../utils";
import { Button } from "../Button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../Dialog";
import { formatBytes } from "./format.logic";
import { stepIndex, type StripImage } from "./image-strip.logic";

/**
 * Captured pictures (per-step screenshots) as a strip of labelled thumbnails.
 * A click opens the picture in a lightbox with previous and next (also on the
 * arrow keys). Thumbnails have a fixed height and load lazily, so a dozen
 * screenshots never stretch the page; the lightbox picture scales to the
 * screen without ever exceeding its own size.
 */
export const ImageStrip: React.FC<{ images: readonly StripImage[] }> = ({ images }) => {
  const [open, setOpen] = useState<number>();
  const current = open === undefined ? undefined : images[open];
  const go = (direction: -1 | 1) => {
    if (open !== undefined) setOpen(stepIndex({ index: open, count: images.length, direction }));
  };
  return (
    <div className="space-y-2" data-testid="image-strip">
      <ul className="flex gap-3 overflow-x-auto rounded-md border border-border bg-card p-3" aria-label="Screenshots">
        {images.map((image, index) => (
          <li key={image.id} className="w-40 shrink-0 space-y-1.5">
            <button
              type="button"
              onClick={() => setOpen(index)}
              aria-label={`Enlarge: ${image.label}`}
              className="block w-full overflow-hidden rounded border border-border bg-surface-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <img
                src={image.src}
                alt={image.label}
                loading="lazy"
                decoding="async"
                className="h-24 w-full object-cover object-top"
              />
            </button>
            <p className="line-clamp-2 text-xs text-foreground" title={image.label}>
              {image.label}
            </p>
          </li>
        ))}
      </ul>
      <Dialog open={current !== undefined} onOpenChange={(next) => !next && setOpen(undefined)}>
        <DialogContent
          size="full"
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") go(-1);
            else if (event.key === "ArrowRight") go(1);
          }}
        >
          {current && (
            <>
              <DialogHeader>
                <DialogTitle className="break-words pr-8 text-base">{current.label}</DialogTitle>
                <DialogDescription>
                  Screenshot {(open ?? 0) + 1} of {images.length} · {formatBytes(current.byteLength)}
                </DialogDescription>
              </DialogHeader>
              <div className="overflow-auto rounded-md border border-border bg-surface-inset">
                <img
                  src={current.src}
                  alt={current.label}
                  className={cn("mx-auto h-auto max-h-[70dvh] w-auto max-w-full object-contain")}
                />
              </div>
              {images.length > 1 && (
                <div className="flex justify-between gap-2">
                  <Button variant="secondary" size="sm" onClick={() => go(-1)}>
                    <ChevronLeft className="mr-1 h-4 w-4" aria-hidden />
                    Previous
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => go(1)}>
                    Next
                    <ChevronRight className="ml-1 h-4 w-4" aria-hidden />
                  </Button>
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};
