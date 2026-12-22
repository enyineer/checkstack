import { createRegisteredContext } from "@checkstack/frontend-api";
import React from "react";
import {
  isErrorVisible,
  type VisibilityState,
} from "./validation-visibility";

interface VisibilityContextValue extends VisibilityState {
  markTouched: (key: string) => void;
}

const VisibilityContext = createRegisteredContext<VisibilityContextValue>(
  "automation-frontend.VisibilityContext",
  {
  touched: new Set(),
  // Outside a provider (stories, isolated tests) keep the old behaviour.
  submitted: true,
  markTouched: () => {},
},
);

export interface ValidationVisibilityController extends VisibilityState {
  markTouched: (key: string) => void;
  /** Reveal every error (the user attempted to save). */
  markSubmitted: () => void;
  /** Whether the error for a page-level field is visible right now. */
  isVisible: (key: string) => boolean;
}

/** State owner: used once by the page, passed to the provider. */
export function useValidationVisibilityState(): ValidationVisibilityController {
  const [touched, setTouched] = React.useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [submitted, setSubmitted] = React.useState(false);

  const markTouched = React.useCallback((key: string) => {
    setTouched((current) =>
      current.has(key) ? current : new Set(current).add(key),
    );
  }, []);
  const markSubmitted = React.useCallback(() => setSubmitted(true), []);
  const isVisible = React.useCallback(
    (key: string) => isErrorVisible({ state: { touched, submitted }, key }),
    [touched, submitted],
  );

  return { touched, submitted, markTouched, markSubmitted, isVisible };
}

export const ValidationVisibilityProvider: React.FC<{
  controller: ValidationVisibilityController;
  children: React.ReactNode;
}> = ({ controller, children }) => {
  const { touched, submitted, markTouched } = controller;
  const value = React.useMemo(
    () => ({ touched, submitted, markTouched }),
    [touched, submitted, markTouched],
  );
  return (
    <VisibilityContext.Provider value={value}>
      {children}
    </VisibilityContext.Provider>
  );
};

/**
 * For a card / sheet: whether its errors are visible plus a `touch` callback
 * to call when the user edits or leaves it (e.g. closes its sheet).
 */
export function useCardErrorVisibility({ key }: { key: string }): {
  visible: boolean;
  touch: () => void;
} {
  const { touched, submitted, markTouched } =
    React.useContext(VisibilityContext);
  const visible = isErrorVisible({ state: { touched, submitted }, key });
  const touch = React.useCallback(() => markTouched(key), [markTouched, key]);
  return { visible, touch };
}
