import React from "react";
import { describeWhoCanOpen, type Gate } from "@checkstack/common";
import { accessApiRef, useApi, useText } from "@checkstack/frontend-api";
import { AccessDenied } from "@checkstack/ui";
import { useCurrentRoute } from "./current-route";
import { PageSkeleton } from "../components/AppSkeletons";
import { ConnectionNotice } from "../components/ConnectionNotice";

/**
 * Guards a route by its gate. The shell (and a deep-linked route) renders
 * before the auth plugin registers, so the AccessApi starts as the hook-free
 * placeholder and is then replaced by the real one, which calls hooks. The
 * app's `PlaceholderApiBoundary` remounts every route on that swap, so the
 * guard never changes its hook order (UX critic M20).
 */
export const RouteGuard: React.FC<{
  children: React.ReactNode;
  gate: Gate;
}> = ({ children, gate }) => {
  const accessApi = useApi(accessApiRef);
  // ONE evaluator for every route: the gate is data (rule, procedure, signed
  // in, team manager, ...), the same value that decides the sidebar entry and
  // the palette result. `useGateAccess` calls a CONSTANT set of hooks - the
  // guard is reconciled in place as the URL changes, so branching the hook
  // calls here would trip the rules of hooks.
  const { allowed, loading, failure } = accessApi.useGateAccess(gate);

  if (loading) {
    return (
      <>
        <ConnectionNotice error={failure?.error} onRetry={failure?.retry} />
        <PageSkeleton />
      </>
    );
  }

  if (!allowed) {
    return <ClosedPage gate={gate} />;
  }

  return <>{children}</>;
};

/**
 * The page behind the guard, closed: its own name, the right that opens it
 * (from the same gate that just refused), and who to ask. The name is the
 * route's, never the object's.
 */
function ClosedPage({ gate }: { gate: Gate }): React.ReactElement {
  const t = useText();
  const { route } = useCurrentRoute();
  const ia = route?.ia;
  const label = ia !== undefined && "label" in ia ? t(ia.label) : undefined;
  return <AccessDenied pageTitle={label ?? "Checkstack"} {...describeWhoCanOpen({ gate })} />;
}
