import { useEffect, useRef, useState } from "react";

/** Observe an element's content box size and whether it has entered the viewport. */
export function useElementSize<T extends HTMLElement>(): {
  ref: React.RefObject<T | null>;
  width: number;
  height: number;
  /** Becomes true once the element is (nearly) visible, then stays true. */
  seen: boolean;
} {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize((prev) =>
        Math.round(prev.width) === Math.round(width) &&
        Math.round(prev.height) === Math.round(height)
          ? prev
          : { width, height },
      );
    });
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
  }, []);

  return { ref, width: size.width, height: size.height, seen };
}
