import React from "react";
import { createRegisteredContext } from "../utils/registered-context";

interface CreateActionReporter {
  report: (action?: React.ReactNode) => void;
}

/** `PageLayout` provides it; {@link usePageCreateAction} reports into it. */
export const PageCreateActionContext = createRegisteredContext<
  CreateActionReporter | undefined
>("ui.PageCreateActionContext");

/**
 * Put the "New x" button of a TAB into the page header, where every page has
 * it. Call it in the tab's component; the button leaves with the tab.
 *
 * ```tsx
 * const create = accessApi.useProcedureAccess(AuthApi.contract.createTeam);
 * usePageCreateAction(create.allowed && <Button onClick={() => navigate("/teams/new")}>New team</Button>);
 * ```
 *
 * While the tab shows an `EmptyState` with `ownsCreateAction`, the header hides
 * the button, so it is never offered twice. A page without tabs passes
 * `createAction` to its layout instead. Does nothing outside a `PageLayout`.
 *
 * @public A tab puts its "New" button in the page header with it.
 */
export function usePageCreateAction(action: React.ReactNode): void {
  const reporter = React.useContext(PageCreateActionContext);
  // Every render, not only when the node changes: a node is new each time. The
  // layout re-renders its header only, because its children stay the same.
  React.useLayoutEffect(() => {
    reporter?.report(action);
  });
  React.useLayoutEffect(() => () => reporter?.report(), [reporter]);
}

/** The layout's side: what the open tab reported, and the value to provide. */
export function useReportedCreateAction(): {
  action: React.ReactNode;
  reporter: CreateActionReporter;
} {
  const [action, setAction] = React.useState<React.ReactNode>();
  const reporter = React.useMemo(() => ({ report: setAction }), []);
  return { action, reporter };
}
