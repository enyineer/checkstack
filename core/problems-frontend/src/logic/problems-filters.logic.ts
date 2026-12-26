import type { ProblemState } from "@checkstack/problems-common";

export type ProblemsView = "active" | "closed" | "all";

/** The query parameters that keep the problems filters in the URL. */
export const PROBLEMS_VIEW_PARAM = "state";
export const PROBLEMS_SYSTEM_PARAM = "system";
export const PROBLEMS_KIND_PARAM = "kind";
export const PROBLEMS_SEARCH_PARAM = "q";

/** Parse `?state=`; anything unknown is the default "open" view. */
export function parseProblemsView(value: string | null): ProblemsView {
  return value === "closed" || value === "all" ? value : "active";
}

export const PROBLEM_STATES_BY_VIEW: Record<ProblemsView, ProblemState[]> = {
  active: ["open", "recovering", "flapping"],
  closed: ["closed"],
  all: ["open", "recovering", "flapping", "closed"],
};

export interface ProblemsFilters {
  view: ProblemsView;
  systemId: string | undefined;
  kindId: string | undefined;
  /** Text in the title. */
  search: string | undefined;
}

const clean = (value: string | null) => (value && value.trim() !== "" ? value : undefined);

/** PURE: the filters encoded in the URL (unknown or empty values are dropped). */
export function parseProblemsFilters({
  searchParams,
}: {
  searchParams: URLSearchParams;
}): ProblemsFilters {
  return {
    view: parseProblemsView(searchParams.get(PROBLEMS_VIEW_PARAM)),
    systemId: clean(searchParams.get(PROBLEMS_SYSTEM_PARAM)),
    kindId: clean(searchParams.get(PROBLEMS_KIND_PARAM)),
    search: clean(searchParams.get(PROBLEMS_SEARCH_PARAM)),
  };
}

/** PURE: a copy of the params with `filters` written (defaults are removed, so a plain URL stays plain). */
export function withProblemsFilters({
  searchParams,
  filters,
}: {
  searchParams: URLSearchParams;
  filters: ProblemsFilters;
}): URLSearchParams {
  const params = new URLSearchParams(searchParams);
  const write = (key: string, value: string | undefined) => {
    if (value === undefined) params.delete(key);
    else params.set(key, value);
  };
  write(PROBLEMS_VIEW_PARAM, filters.view === "active" ? undefined : filters.view);
  write(PROBLEMS_SYSTEM_PARAM, filters.systemId);
  write(PROBLEMS_KIND_PARAM, filters.kindId);
  write(PROBLEMS_SEARCH_PARAM, filters.search?.trim() ? filters.search : undefined);
  return params;
}

/** PURE: the count line: "15 open", "3 closed", "18 problems". */
export function problemsCountLabel({
  total,
  view,
}: {
  total: number;
  view: ProblemsView;
}): string {
  if (view === "active") return `${total} open`;
  if (view === "closed") return `${total} closed`;
  return `${total} ${total === 1 ? "problem" : "problems"}`;
}
