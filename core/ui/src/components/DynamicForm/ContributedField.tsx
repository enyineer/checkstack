import React from "react";
import {
  FieldRendererSlot,
  selectFieldRenderer,
  useSlotExtensions,
  type FieldRendererProps,
} from "@checkstack/frontend-api";

/**
 * The renderer plugins contributed for a field kind (highest rank wins), or
 * `undefined`. Renderers are eager components (`defineFieldRenderer`); a
 * renderer that needs a heavy dependency lazy-loads it inside itself.
 */
export function useFieldRenderer(
  kind: string | undefined,
): React.ComponentType<FieldRendererProps<unknown>> | undefined {
  const extensions = useSlotExtensions(FieldRendererSlot);
  return React.useMemo(() => {
    if (kind === undefined) return;
    return selectFieldRenderer({ extensions, kind })?.component;
  }, [extensions, kind]);
}

/**
 * Keeps a broken contributed renderer from taking the whole form down: the
 * field shows `fallback` (the kind's plain input) instead.
 */
export class FieldRendererBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render(): React.ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** A notice under a field that renders a fallback input. */
export const FieldFallbackNotice: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => <p className="text-xs text-muted-foreground">{children}</p>;
