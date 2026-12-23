/**
 * Who a read belongs to: the page, or the shell around it (sidebar counts, the
 * bell, starred items, access facts). The top bar says how old the PAGE is and
 * whether part of it failed, so it must tell the two apart. The scope travels
 * as `meta` of the query observer, because one cached query can be read by both.
 */
import { useContext, type ReactElement, type ReactNode } from "react";
import { createRegisteredContext } from "./registered-context";

export type QueryScope = "page" | "shell";

const QueryScopeContext = createRegisteredContext<QueryScope>(
  "frontend-api.QueryScope",
  "page",
);

/** Every read below belongs to the shell, not to the current page. */
export function ShellQueries({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  return (
    <QueryScopeContext.Provider value="shell">
      {children}
    </QueryScopeContext.Provider>
  );
}

const META = {
  page: { scope: "page" },
  shell: { scope: "shell" },
} as const satisfies Record<QueryScope, { scope: QueryScope }>;

/** The observer `meta` of a read made here (a stable object per scope). */
export function useQueryScopeMeta(): { scope: QueryScope } {
  return META[useContext(QueryScopeContext)];
}

/** The observer `meta` of an access fact: always the shell's. */
export const SHELL_QUERY_META: { scope: QueryScope } = META.shell;

/** The scope an observer's `meta` names; a read without one is the page's. */
export function queryScopeOf(
  meta: Readonly<Record<string, unknown>> | undefined,
): QueryScope {
  return meta?.scope === "shell" ? "shell" : "page";
}
