import { useLayoutEffect, useState } from "react";

interface Size {
  width: number;
  height: number;
}

const px = (value: string): number => Number.parseFloat(value) || 0;

/**
 * The content box in layout pixels, like `ResizeObserver` reports it. (A client
 * rect would also count the scale of a wall screen.)
 */
function contentBox(el: HTMLElement): Size {
  const style = getComputedStyle(el);
  return {
    width: Math.max(0, el.clientWidth - px(style.paddingLeft) - px(style.paddingRight)),
    height: Math.max(0, el.clientHeight - px(style.paddingTop) - px(style.paddingBottom)),
  };
}

/**
 * An element's content box size and whether it has entered the viewport.
 *
 * The first measurement happens before the browser paints: content that waits
 * for a size (a chart) is there in the first picture, not blank for a moment.
 * `ref` is a callback, so an element that mounts later than the hook is
 * measured too.
 */
export function useElementSize<T extends HTMLElement>(): {
  ref: (el: T | null) => void;
  width: number;
  height: number;
  /** Becomes true once the element is (nearly) visible, then stays true. */
  seen: boolean;
} {
  const [el, setEl] = useState<T | null>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [seen, setSeen] = useState(false);

  useLayoutEffect(() => {
    if (el === null) return;
    const update = ({ width, height }: Size): void =>
      setSize((prev) =>
        Math.round(prev.width) === Math.round(width) &&
        Math.round(prev.height) === Math.round(height)
          ? prev
          : { width, height },
      );
    update(contentBox(el));
    const ro = new ResizeObserver(([entry]) => update(entry.contentRect));
    ro.observe(el);
    let io: IntersectionObserver | undefined;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
    } else {
      io = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting) {
            setSeen(true);
            io?.disconnect();
          }
        },
        { rootMargin: "200px" },
      );
      io.observe(el);
    }
    return () => {
      ro.disconnect();
      io?.disconnect();
    };
  }, [el]);

  return { ref: setEl, width: size.width, height: size.height, seen };
}
