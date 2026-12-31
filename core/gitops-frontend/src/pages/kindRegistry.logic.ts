import {
  CHECKSTACK_NAMESPACE,
  namespaceOf,
  parseQualifiedKindName,
  qualifiedKindName,
  type KindDescription,
} from "@checkstack/gitops-common";
import { kindLabel } from "../components/gitopsDisplay.logic";

export interface KindGroup {
  /** Plugin title, or "Other" for kinds without one. */
  title: string;
  kinds: KindDescription[];
}

const OTHER = "Other";

/** What tells a kind apart: `System`, or `acme.com/System`. */
export const kindIdOf = ({ apiVersion, kind }: KindDescription): string =>
  qualifiedKindName({ namespace: namespaceOf(apiVersion), kind });

/** Whether a kind matches a free-text search (name, plugin, summary, extensions). */
export function kindMatches({
  kind,
  query,
}: {
  kind: KindDescription;
  query: string;
}): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === "") return true;
  const haystack = [
    kind.kind,
    kindLabel({ kind: kind.kind, namespace: namespaceOf(kind.apiVersion) }),
    kind.plugin?.title ?? "",
    kind.docs?.summary ?? "",
    ...kind.extensions.map((extension) => extension.namespace),
  ]
    .join("\n")
    .toLowerCase();
  return haystack.includes(needle);
}

/** Kinds filtered by the query and grouped by plugin title (groups and kinds sorted). */
export function groupKinds({
  kinds,
  query,
}: {
  kinds: KindDescription[];
  query: string;
}): KindGroup[] {
  const groups = new Map<string, KindDescription[]>();
  for (const kind of kinds) {
    if (!kindMatches({ kind, query })) continue;
    const title = kind.plugin?.title ?? OTHER;
    groups.set(title, [...(groups.get(title) ?? []), kind]);
  }
  return [...groups.entries()]
    .toSorted(([a], [b]) => {
      if (a === OTHER) return 1;
      if (b === OTHER) return -1;
      return a.localeCompare(b);
    })
    .map(([title, list]) => ({
      title,
      kinds: list.toSorted((a, b) => a.kind.localeCompare(b.kind)),
    }));
}

export type KindView = "overview" | "validate" | "kind";

export interface KindSelection {
  view: KindView;
  /** The kind's `kindIdOf`. */
  kind?: string;
  tab: KindTab;
}

export const KIND_TABS = ["about", "fields", "examples", "extensions", "variants", "editor"] as const;
export type KindTab = (typeof KIND_TABS)[number];

/** Parse `?view=` / `?kind=` (with `&namespace=` outside Checkstack) / `?tab=`. An unknown kind falls back to the overview. */
export function parseSelection({
  search,
  kinds,
}: {
  search: URLSearchParams;
  kinds: KindDescription[];
}): KindSelection {
  const view = search.get("view");
  const kindName = search.get("kind");
  const tabParam = search.get("tab");
  const tab = KIND_TABS.find((candidate) => candidate === tabParam) ?? "about";
  const wanted =
    kindName === null
      ? undefined
      : qualifiedKindName({
          namespace: search.get("namespace") ?? CHECKSTACK_NAMESPACE,
          kind: kindName,
        });
  if (wanted !== undefined && kinds.some((kind) => kindIdOf(kind) === wanted)) {
    return { view: "kind", kind: wanted, tab };
  }
  if (view === "validate") return { view: "validate", tab };
  return { view: "overview", tab };
}

/** The query string for a selection (the overview is the empty string). */
export function selectionToSearch({
  selection,
}: {
  selection: KindSelection;
}): string {
  const params = new URLSearchParams();
  if (selection.view === "kind" && selection.kind) {
    // Checkstack's kinds keep their URLs.
    const { namespace, kind } = parseQualifiedKindName(selection.kind);
    params.set("kind", kind);
    if (namespace !== CHECKSTACK_NAMESPACE) params.set("namespace", namespace);
    if (selection.tab !== "about") params.set("tab", selection.tab);
  } else if (selection.view === "validate") {
    params.set("view", "validate");
  }
  return params.toString();
}

/** File name offered when downloading an example, for example `system.yaml`. */
export function exampleFileName({ kind }: { kind: string }): string {
  const slug = kind
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-|-$/g, "");
  return `${slug === "" ? "manifest" : slug}.yaml`;
}
