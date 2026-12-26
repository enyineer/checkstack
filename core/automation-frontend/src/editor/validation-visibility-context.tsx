import { createRegisteredContext } from "@checkstack/frontend-api";
import React from "react";
import { defPathKey } from "./editor-validation";
import {
  isErrorVisible,
  type VisibilityState,
} from "./validation-visibility";

/** Opens the card of one trigger, condition or step. */
type OpenCard = () => void;

interface VisibilityContextValue extends VisibilityState {
  markTouched: (key: string) => void;
  /** Whether a card that appears now belongs to a saved automation. */
  isStored: () => boolean;
  /** Cards by their place in the definition; returns the undo. */
  registerCard: (input: { placeKey: string; open: OpenCard }) => () => void;
}

const unregister = () => {};

const VisibilityContext = createRegisteredContext<VisibilityContextValue>(
  "automation-frontend.VisibilityContext",
  {
  touched: new Set(),
  // Outside a provider (stories, isolated tests) keep the old behavior.
  submitted: true,
  markTouched: () => {},
  isStored: () => false,
  registerCard: () => unregister,
},
);

export interface ValidationVisibilityController extends VisibilityState {
  markTouched: (key: string) => void;
  /** Reveal every error (the user attempted to save). */
  markSubmitted: () => void;
  /** Whether the error for a page-level field is visible right now. */
  isVisible: (key: string) => boolean;
  /**
   * Open the card that has the problem at `path`. The card of a step inside a
   * closed step is not on the page yet, so the nearest card around it opens.
   * Returns whether there was one.
   */
  openCard: (path: ReadonlyArray<string | number>) => boolean;
  registerCard: VisibilityContextValue["registerCard"];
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

  const cards = React.useRef(new Map<string, OpenCard>());
  const registerCard = React.useCallback<VisibilityContextValue["registerCard"]>(
    ({ placeKey, open }) => {
      cards.current.set(placeKey, open);
      return () => {
        if (cards.current.get(placeKey) === open) cards.current.delete(placeKey);
      };
    },
    [],
  );
  const openCard = React.useCallback((path: ReadonlyArray<string | number>) => {
    for (let length = path.length; length > 0; length--) {
      const open = cards.current.get(defPathKey(path.slice(0, length)));
      if (!open) continue;
      open();
      return true;
    }
    return false;
  }, []);

  return { touched, submitted, markTouched, markSubmitted, isVisible, openCard, registerCard };
}

export const ValidationVisibilityProvider: React.FC<{
  controller: ValidationVisibilityController;
  /** The automation is saved already: its problems show without a save attempt. */
  stored?: boolean;
  children: React.ReactNode;
}> = ({ controller, stored = false, children }) => {
  const { touched, submitted, markTouched, registerCard } = controller;
  const value = React.useMemo(
    () => ({
      touched,
      submitted,
      markTouched,
      registerCard,
      isStored: () => stored,
    }),
    [touched, submitted, markTouched, registerCard, stored],
  );
  return (
    <VisibilityContext.Provider value={value}>
      {children}
    </VisibilityContext.Provider>
  );
};

/**
 * Around the lists of cards. The cards that appear together with it are the
 * saved ones of a stored automation; a card added later is new, and stays
 * quiet until it was touched.
 */
export const CardListBoundary: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const parent = React.useContext(VisibilityContext);
  const appearing = React.useRef(true);
  React.useEffect(() => {
    appearing.current = false;
  }, []);
  const { isStored } = parent;
  const value = React.useMemo(
    () => ({ ...parent, isStored: () => appearing.current && isStored() }),
    [parent, isStored],
  );
  return <VisibilityContext.Provider value={value}>{children}</VisibilityContext.Provider>;
};

/**
 * For the card of a trigger, a condition or a step: whether its errors are
 * visible, plus a `touch` callback for when the user leaves it. The card also
 * registers its place, so the save bar can open it.
 */
export function useCardErrorVisibility({
  key,
  path,
  open,
}: {
  key: string;
  /** Where the item is in the definition, e.g. `["triggers", 0]`. */
  path: ReadonlyArray<string | number>;
  /** Opens the item's editor. */
  open: () => void;
}): {
  visible: boolean;
  touch: () => void;
} {
  const { touched, submitted, markTouched, isStored, registerCard } =
    React.useContext(VisibilityContext);
  const [stored] = React.useState(() => isStored());
  const visible = stored || isErrorVisible({ state: { touched, submitted }, key });
  const touch = React.useCallback(() => markTouched(key), [markTouched, key]);
  const placeKey = defPathKey(path);
  const openRef = React.useRef(open);
  openRef.current = open;
  React.useEffect(
    () => registerCard({ placeKey, open: () => openRef.current() }),
    [registerCard, placeKey],
  );
  return { visible, touch };
}
