import { lazy, Suspense } from "react";
import { Settings } from "lucide-react";
import { useMemo } from "react";
import { type BrandIconName, type PluginIcon } from "@checkstack/common";
import { sanitizeSvg } from "@checkstack/common/host";
import { brandIcons } from "./BrandIcon";
import type { IconComponent } from "./primitive-props";

// Re-export the icon-name types for convenience.
export type { IconName, LucideIconName, PluginIcon } from "@checkstack/common";

/**
 * Props for the DynamicIcon component
 */
export interface DynamicIconProps {
  /**
   * A {@link PluginIcon}: a lucide name (PascalCase, e.g. 'HeartPulse'), a
   * built-in brand name ('Github', 'Gitlab'), or a plugin-supplied logo as
   * `{ svg }` (sanitized, inline, inherits `currentColor`) or `{ url }`
   * (rendered as an `<img>`).
   */
  name?: PluginIcon;
  /** CSS class name to apply to the icon */
  className?: string;
  /** Fallback icon if name is not provided */
  fallback?: IconComponent;
}

// The lucide icon set is loaded lazily through `iconRegistry` (see that file):
// importing lucide's `icons` map eagerly would ship the entire ~1600-icon set
// in the initial bundle. `RegistryIcon` is the only importer of that map, and
// it's behind React.lazy, so the icon set is fetched on demand the first time a
// data-driven icon renders - never in the initial load.
const RegistryIcon = lazy(() => import("./iconRegistry"));

function isBrandIcon(name: string): name is BrandIconName {
  return Object.prototype.hasOwnProperty.call(brandIcons, name);
}

/** Inline plugin-supplied SVG, re-sanitized here (the DTO is untrusted input). */
function InlineSvgIcon({ svg, className }: { svg: string; className: string }) {
  const safe = useMemo(() => sanitizeSvg({ svg }), [svg]);
  if (safe === undefined) return <span aria-hidden className={className} />;
  return (
    <span
      aria-hidden
      className={`${className} inline-flex shrink-0 items-center justify-center [&>svg]:size-full`}
      // `safe` is the output of the allow-list sanitizer, never the raw input.
      dangerouslySetInnerHTML={{ __html: safe }}
    />
  );
}

/**
 * Dynamically renders a {@link PluginIcon}: a name, or a plugin-supplied `{ svg }` / `{ url }` logo. Lucide icons are code-split into a single
 * on-demand chunk; vendored brand icons render synchronously. Falls back to the
 * Settings icon if no name is provided.
 *
 * @example
 * <>
 *   <DynamicIcon name="CircleExclamationPoint" />
 *   <DynamicIcon name="Github" className="h-6 w-6" />
 *   <DynamicIcon name={{ svg: "<svg viewBox=\"0 0 24 24\"><path d=\"M0 0h24v24H0z\"/></svg>" }} />
 * </>
 */
export function DynamicIcon({
  name,
  className = "h-5 w-5",
  fallback: FallbackIcon = Settings,
}: DynamicIconProps) {
  if (!name) {
    return <FallbackIcon className={className} />;
  }

  if (typeof name === "object") {
    if ("svg" in name) {
      return <InlineSvgIcon svg={name.svg} className={className} />;
    }
    return (
      <img
        src={name.url}
        alt=""
        aria-hidden
        loading="lazy"
        referrerPolicy="no-referrer"
        className={`${className} shrink-0 object-contain`}
      />
    );
  }

  // Brand marks lucide v1 removed - render the vendored component synchronously.
  if (isBrandIcon(name)) {
    const Brand = brandIcons[name];
    return <Brand className={className} />;
  }

  return (
    // Invisible, correctly-sized placeholder while the icon chunk loads, so
    // there's no layout shift and no flash of a wrong (fallback) icon.
    <Suspense fallback={<span aria-hidden className={className} />}>
      <RegistryIcon name={name} className={className} />
    </Suspense>
  );
}
