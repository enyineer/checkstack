import { createRegisteredContext } from "../../utils/registered-context";
import React from "react";
import {
  OptionsResolverSlot,
  rpcApiRef,
  useOptionalApi,
  useSlotExtensions,
} from "@checkstack/frontend-api";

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
}

const EMPTY_HOST: FormHostValue = {};
const FormHostContext = createRegisteredContext<FormHostValue>(
  "ui.FormHostContext",
  EMPTY_HOST,
);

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
