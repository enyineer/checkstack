import React from "react";
import {
  auditChangeLevelGate,
  describeWhoCanChange,
  type Gate,
} from "@checkstack/common";
import { accessApiRef, useApi } from "@checkstack/frontend-api";
import { AccessDenied } from "@checkstack/ui";
import { PageSkeleton } from "../components/AppSkeletons";
import { useAccessApiKey } from "./RightPanel";

/**
 * Guards a route by its gate. The shell (and a deep-linked route) renders
 * before the auth plugin registers, so the AccessApi starts as the hook-free
 * stub and is then replaced by the real one, which calls hooks. Keying the
 * guard on the AccessApi instance remounts it on that swap instead of
 * changing its hook order (UX critic M20: "change in the order of Hooks
 * called by RouteGuard" on a deep link such as /settings/announcements).
 */
export const RouteGuard: React.FC<{
  children: React.ReactNode;
  gate: Gate;
}> = ({ children, gate }) => {
  const accessApiKey = useAccessApiKey();
  return (
    <RouteGuardForAccessApi key={accessApiKey} gate={gate}>
      {children}
    </RouteGuardForAccessApi>
  );
};

const RouteGuardForAccessApi: React.FC<{
  children: React.ReactNode;
  gate: Gate;
}> = ({ children, gate }) => {
  const accessApi = useApi(accessApiRef);
  // ONE evaluator for every route: the gate is data (rule, procedure, signed
  // in, team manager, ...), the same value that decides the sidebar entry and
  // the palette result. `useGateAccess` calls a CONSTANT set of hooks - the
  // guard is reconciled in place as the URL changes, so branching the hook
  // calls here would trip the rules of hooks.
  const { allowed, loading } = accessApi.useGateAccess(gate);

  if (loading) {
    return <PageSkeleton />;
  }

  if (!allowed) {
    // Say who CAN get in, derived from the same gate that just refused them.
    // Only for change-level gates: a read gate has no "change" to describe.
    const hint =
      auditChangeLevelGate({ gate }).length === 0
        ? describeWhoCanChange({ gate })
        : undefined;
    // The whole screen: its title is the page's one h1.
    return <AccessDenied hint={hint} titleAs="h1" />;
  }

  return <>{children}</>;
};
