import React from "react";
import {
  OptionsResolverSlot,
  rpcApiRef,
  useOptionalApi,
  useSlotExtensions,
} from "@checkstack/frontend-api";

import type { ResultEnvelope } from "@checkstack/common";
import {
  createOptionsResolverProxy,
  indexContributedResolvers,
} from "./optionsResolvers.logic";
import type { OptionsResolver } from "./types";

/**
 * What the page hosting a form supplies ONCE for every field in it, instead
 * of threading props through each form: values outside the form a field
 * depends on (`hostValues`, e.g. the strategy config a collector's span
 * picker reads) and the stored secret names a secret field can reference.
 */
export interface FormHostValue {
  hostValues?: Readonly<Record<string, unknown>>;
  secretNames?: readonly string[];
  /** The check item the form belongs to (set by the health-check editor). */
  item?: FormHostItem;
}

/** Patch applied to ONE test run only (never saved). */
export interface FormHostTestPatch {
  /** Merged over this item's config for the run (e.g. `{ upToStep, snapshot }`). */
  configPatch?: Readonly<Record<string, unknown>>;
  /** Merged over the check's strategy config for the run (e.g. `{ screenshots: "all" }`). */
  strategyConfigPatch?: Readonly<Record<string, unknown>>;
}

/** What an item's field editor may do with the page's Test now. */
export interface FormHostItemTest {
  /** The last test result of the whole check (undefined before the first run). */
  result: ResultEnvelope | undefined;
  /** The draft changed since `result`. */
  stale: boolean;
  running: boolean;
  /** Why the last run failed to complete (a server or transport error), if it did. */
  error?: string;
  /** Test now is possible right now. */
  canRun: boolean;
  /** Why it is not (shown beside a disabled button). */
  disabledReason?: string;
  /** Run Test now with a one-off patch; resolves with the result, or undefined when the run failed or was not possible. */
  run: (args?: FormHostTestPatch) => Promise<ResultEnvelope | undefined>;
}

/** The check item a form edits. */
export interface FormHostItem {
  /** Id of the item (collector entry) within the check. */
  id: string;
  /** Set when this server cannot run the item's check type (the strategy's readiness reason). */
  unavailableReason?: string;
  test?: FormHostItemTest;
}

const EMPTY_HOST: FormHostValue = {};
const FormHostContext = React.createContext<FormHostValue>(EMPTY_HOST);

/** Supply host values to every form below. Memoize `value` (forms re-render on change). */
export const FormHostProvider: React.FC<{
  value: FormHostValue;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <FormHostContext.Provider value={value}>{children}</FormHostContext.Provider>
);

/** The nearest {@link FormHostProvider} value (empty when none). */
export function useFormHost(): FormHostValue {
  return React.useContext(FormHostContext);
}

const EMPTY_VALUES: Readonly<Record<string, unknown>> = {};

/**
 * The `optionsResolvers` every form uses: the page's explicit resolvers plus
 * every resolver plugins contributed through `OptionsResolverSlot`. The
 * returned object is stable for the form's lifetime; each call reads the
 * latest contributions, explicit map and host values.
 */
export function useFormOptionsResolvers(
  explicit?: Record<string, OptionsResolver>,
): Record<string, OptionsResolver> {
  const extensions = useSlotExtensions(OptionsResolverSlot);
  const rpcApi = useOptionalApi(rpcApiRef);
  const { hostValues } = useFormHost();

  const contributed = React.useMemo(
    () => indexContributedResolvers({ extensions }),
    [extensions],
  );
  const latest = React.useRef({ explicit, contributed, rpcApi, hostValues });
  latest.current = { explicit, contributed, rpcApi, hostValues };

  return React.useMemo(
    () =>
      createOptionsResolverProxy({
        getExplicit: () => latest.current.explicit,
        getContributed: () => latest.current.contributed,
        getArgs: () => ({
          hostValues: latest.current.hostValues ?? EMPTY_VALUES,
          rpcApi: latest.current.rpcApi,
        }),
      }),
    [],
  );
}
