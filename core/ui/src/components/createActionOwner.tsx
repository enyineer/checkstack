import { createRegisteredContext } from "../utils/registered-context";
import React from "react";

/**
 * How an empty state tells its page that IT now carries the page's create
 * action. `PageLayout` provides it; {@link EmptyState} (with
 * `ownsCreateAction`) claims it while mounted, and the page hides its header
 * `createAction` for that time, so "Create X" is offered ONCE.
 */
export const CreateActionOwnerContext = createRegisteredContext<{ claim: () => () => void } | undefined>(
  "ui.CreateActionOwnerContext",
);

/**
 * The state behind a create-action scope: `visible` is false while an
 * {@link EmptyState} with `ownsCreateAction` is mounted under `value`'s
 * provider. `PageLayout` uses it for its header `createAction`; a section
 * with its own header (a tab of a manage page) calls it directly:
 *
 * ```tsx
 * const scope = useCreateActionScope();
 * return (
 *   <CreateActionOwnerContext.Provider value={scope.value}>
 *     <Header>{scope.visible && <Button>Add group</Button>}</Header>
 *     {empty ? <EmptyState ownsCreateAction actions={<Button>Add group</Button>} /> : list}
 *   </CreateActionOwnerContext.Provider>
 * );
 * ```
 */
export function useCreateActionScope(): {
  visible: boolean;
  value: { claim: () => () => void };
} {
  // A count, so two owners never un-hide the action early.
  const [owners, setOwners] = React.useState(0);
  const value = React.useMemo(
    () => ({
      claim: () => {
        setOwners((count) => count + 1);
        return () => setOwners((count) => count - 1);
      },
    }),
    [],
  );
  return { visible: owners === 0, value };
}
