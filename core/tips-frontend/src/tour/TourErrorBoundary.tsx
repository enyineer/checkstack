import {
  Component,
  createElement,
  type FunctionComponent,
  type ReactNode,
} from "react";

/**
 * The tour is an extra on top of the app. Whatever goes wrong inside it (a
 * malformed chapter, a failing gate probe) is logged and renders nothing, so it
 * can never reach the shell's error boundary and replace a page.
 */
export class TourErrorBoundary extends Component<
  { label: string; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: Error): void {
    console.error(`[tour] ${this.props.label} failed and was hidden`, error);
  }

  render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

/** Wrap a tour surface so it can fail alone. */
export function guardTour<TProps>({
  Component: Inner,
  label,
}: {
  Component: FunctionComponent<TProps>;
  label: string;
}): FunctionComponent<TProps> {
  const Guarded: FunctionComponent<TProps> = (props) => (
    <TourErrorBoundary label={label}>
      {createElement(Inner as FunctionComponent<object>, props as object)}
    </TourErrorBoundary>
  );
  Guarded.displayName = `Guarded(${label})`;
  return Guarded;
}
