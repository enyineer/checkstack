import React from "react";

/**
 * Whether a CSS media query matches, kept in sync with the window. Without
 * `matchMedia` (tests, SSR) it reports `fallback`.
 */
export function useMediaQuery({
  query,
  fallback = true,
}: {
  query: string;
  fallback?: boolean;
}): boolean {
  const [matches, setMatches] = React.useState(() =>
    typeof globalThis.matchMedia === "function"
      ? globalThis.matchMedia(query).matches
      : fallback,
  );
  React.useEffect(() => {
    if (typeof globalThis.matchMedia !== "function") return;
    const list = globalThis.matchMedia(query);
    setMatches(list.matches);
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}
