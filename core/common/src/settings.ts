import { pluginError } from "./plugin-errors";
import { z } from "zod";
import { IaNodes, type IaNodeId } from "./ia";
import type { LucideIconName } from "./icons";
import { resolveText, type Text } from "./text";
import { auditChangeLevelGate, auditGateCapabilities } from "./gate-audit";
import {
  assertValidGate,
  evaluateGate,
  type Gate,
  type GatePrincipal,
} from "./gate";

/**
 * Settings descriptor model (binding decision D2: settings URLs are
 * `/settings/<page>`, the group is DATA on the descriptor, never a URL segment).
 *
 * ONE definition per settings page, declared in the owning plugin's `*-common`
 * package, is read by:
 *  - the settings shell (navigation, page frame, access gating, search),
 *  - the command palette (settings results), and
 *  - AI agents (`command.findSettings` returns the page, its deep link and the
 *    tools that change each section).
 *
 * Pure data and pure functions: no React, no backend imports, so every
 * `*-common` package may depend on it (dependency direction rule).
 */

// ─── Groups ─────────────────────────────────────────────────────────────────

/** The settings groups. A group is data, never part of the URL. */
export const SettingsGroups = {
  personal: "personal",
  organization: "organization",
  platform: "platform",
  /** What this installation is: version, updates, usage reports. For everyone. */
  installation: "installation",
} as const;

export type SettingsGroup = (typeof SettingsGroups)[keyof typeof SettingsGroups];

export const settingsGroupSchema = z.enum([
  SettingsGroups.personal,
  SettingsGroups.organization,
  SettingsGroups.platform,
  SettingsGroups.installation,
]);

export interface SettingsGroupMeta {
  label: Text;
  /** Who the group is for, shown next to its heading. */
  audience: "you" | "managers" | "admins" | "everyone";
  /** Display order (lower first). */
  order: number;
  /** The IA node the group corresponds to (sidebar, breadcrumbs, `check:ia`). */
  iaNode: IaNodeId;
}

export const SETTINGS_GROUP_META: Readonly<
  Record<SettingsGroup, SettingsGroupMeta>
> = {
  personal: {
    label: "Personal",
    audience: "you",
    order: 0,
    iaNode: IaNodes.settingsPersonal,
  },
  organization: {
    label: "Organization",
    audience: "managers",
    order: 1,
    iaNode: IaNodes.settingsOrganization,
  },
  platform: {
    label: "Platform",
    audience: "admins",
    order: 2,
    iaNode: IaNodes.settingsPlatform,
  },
  installation: {
    label: "Installation",
    audience: "everyone",
    order: 3,
    // Directly under Settings: a reader may open it, and Platform shows only
    // what the caller can change.
    iaNode: IaNodes.settings,
  },
};

/** Root path of the settings area. */
export const SETTINGS_ROOT_PATH = "/settings";

// ─── Descriptors ────────────────────────────────────────────────────────────

/** A searchable field of a section; deep-linked with `#field-<id>`. */
export interface SettingsFieldDescriptor {
  id: string;
  label: Text;
  keywords?: readonly string[];
}

export interface SettingsSectionDescriptor {
  /** URL segment: `/settings/<page>/<section>`. Kebab case. */
  id: string;
  label: Text;
  description?: Text;
  keywords?: readonly string[];
  fields?: readonly SettingsFieldDescriptor[];
  /**
   * Who sees this section (see `Gate`). Settings show only what you can
   * change: an Organization or Platform section is gated on the contract
   * procedure that writes (`{ procedure }`), a manage-level rule, or a team
   * capability; never a read rule.
   */
  gate: Gate;
  /**
   * The section is served by its OWN page at `/settings/<page>/<section>`
   * (instead of a card or tab of the page body). `key` is the local route key
   * (route id `<pluginId>.<key>`) and `legacy` the old absolute paths that
   * redirect there. Route ids are stored (stars, findability counters), so a
   * section that already shipped as a page keeps its key.
   */
  route?: SettingsRouteNames;
  /**
   * AI tools that read or change this section, as `<pluginId>.<procedure>`
   * names (e.g. `secrets.listSecrets`). Returned by `command.findSettings` so
   * an agent goes straight to the right tool; validated by
   * `bun run check:ai-surface`.
   */
  aiTools?: readonly string[];
  order?: number;
}

/** Naming of a route synthesized from a settings descriptor. */
export interface SettingsRouteNames {
  /** Local route key; the route id is `<pluginId>.<key>`. */
  key: string;
  /** Old absolute paths (same `:param` names) that permanently redirect here. */
  legacy?: readonly string[];
}

/**
 * Names of the routes a page's descriptor synthesizes. Route ids are STORED
 * (starred pages, findability counters), so a page that already shipped keeps
 * its keys; a new page needs none (the defaults derive from the page id).
 */
export interface SettingsPageRouteNames {
  /** Key of `/settings/<id>`. Default: the page id in camelCase. */
  page?: string;
  /** Key of `/settings/<id>/:section`. Default: `<page key>Section`. */
  section?: string;
  /** Old absolute paths that redirect to the page. */
  legacy?: readonly string[];
}

/** A sub-page of a settings page (`/settings/<page>/<path>`), `:param` allowed. */
export interface SettingsSubRoute {
  /**
   * Path below the page, e.g. `/install` or `/secret/:name`.
   * `/settings/<page>/<segment>` belongs to the sections, so the path may not
   * start with a section id and may not be one bare parameter (`/:name`).
   */
  path: string;
  /** Breadcrumb label. */
  label: Text;
  /** Local route key (route id `<pluginId>.<key>`). */
  key: string;
  legacy?: readonly string[];
  /**
   * Key of another sub-route of the same page that is this sub-page's parent
   * in the breadcrumbs (e.g. a connection editor below its provider's
   * connection list). Declare the parent first. Default: the page itself.
   */
  parent?: string;
  /**
   * Who may open the sub-page. Default: whoever may open the page (any
   * section's gate). Set it when the sub-page needs a stricter or different
   * rule than the page itself.
   */
  gate?: Gate;
}

export interface SettingsPageDescriptor {
  /** Owning plugin id. */
  pluginId: string;
  /** Page id: the URL segment `/settings/<id>`. Unique across the registry. */
  id: string;
  group: SettingsGroup;
  /** Sentence case. */
  label: Text;
  /** One line shown under the page title and in search results. */
  description: Text;
  /** Lucide icon of the page: sidebar landing, settings nav and palette. */
  icon: LucideIconName;
  keywords?: readonly string[];
  order?: number;
  sections: readonly SettingsSectionDescriptor[];
  /** Route naming and old URLs of the page route (see `settingsRoutes`). */
  routes?: SettingsPageRouteNames;
  /** Explicit sub-pages rendered by the page (`:param` segments allowed). */
  subRoutes?: readonly SettingsSubRoute[];
}

/**
 * A section contributed by one plugin to ANOTHER plugin's page, addressed by
 * the target page id string (so the contributor never imports the page owner).
 */
export interface ContributedSettingsSection {
  /** Target page id. */
  pageId: string;
  /** Contributing plugin id. */
  pluginId: string;
  section: SettingsSectionDescriptor;
}

const SETTINGS_ID_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FIELD_ID_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;

function assertId({
  value,
  what,
  regex = SETTINGS_ID_REGEX,
}: {
  value: string;
  what: string;
  regex?: RegExp;
}): void {
  if (!regex.test(value)) {
    throw pluginError({ code: "CSP313", message: `Invalid settings ${what} id "${value}": use lowercase kebab case (e.g. "notification-routing").` });
  }
}

function validateSection({
  section,
  where,
}: {
  section: SettingsSectionDescriptor;
  where: string;
}): void {
  assertId({ value: section.id, what: `section (${where})` });
  assertValidGate({
    gate: section.gate,
    where: `Settings section "${where}/${section.id}"`,
  });
  const fieldIds = new Set<string>();
  for (const field of section.fields ?? []) {
    assertId({
      value: field.id,
      what: `field (${where}/${section.id})`,
      regex: FIELD_ID_REGEX,
    });
    if (fieldIds.has(field.id)) {
      throw pluginError({ code: "CSP313", message: `Settings section "${where}/${section.id}" declares the field "${field.id}" twice.` });
    }
    fieldIds.add(field.id);
  }
  for (const tool of section.aiTools ?? []) {
    if (!/^[a-z0-9-]+\.[a-zA-Z0-9_]+$/.test(tool)) {
      throw pluginError({ code: "CSP313", message: `Settings section "${where}/${section.id}" names the AI tool "${tool}": use "<pluginId>.<procedure>".` });
    }
  }
}

/**
 * Why a sub-route and the sections of its page cannot both have an address,
 * or undefined. `/settings/<page>/<segment>` names a section, so a sub-route
 * may not start with a section id and may not be one bare parameter: a secret
 * called "storage" could then never be opened, or the section never would.
 */
export function subRouteSectionClash({
  path,
  sectionIds,
}: {
  /** Path below the page, e.g. `/install` or `/secret/:name`. */
  path: string;
  sectionIds: readonly string[];
}): string | undefined {
  const [head = "", ...rest] = path.split("/").filter(Boolean);
  if (head.startsWith(":")) {
    // `/:id/edit` is one segment longer than any section, so it is free.
    if (rest.length > 0 || sectionIds.length === 0) return undefined;
    const names = sectionIds.map((id) => `"${id}"`).join(", ");
    return `the sub-route "${path}" has the same address as the section${sectionIds.length === 1 ? "" : "s"} ${names}. Put a fixed word in front of it, e.g. "/item/${head}".`;
  }
  if (!sectionIds.includes(head)) return undefined;
  return `the sub-route "${path}" has the same address as the section "${head}". Sections and sub-routes share one namespace: rename one of them.`;
}

/**
 * Declare a settings page. Validates ids, gates and the shared section /
 * sub-route namespace, and returns the descriptor unchanged (with its literal
 * type, so `settingsRouteMap` can type the route keys and their params).
 */
export function defineSettingsPage<const P extends SettingsPageDescriptor>(
  page: P,
): P {
  assertId({ value: page.id, what: "page" });
  settingsGroupSchema.parse(page.group);
  const segments = new Set<string>();
  for (const section of page.sections) {
    validateSection({ section, where: page.id });
    if (segments.has(section.id)) {
      throw pluginError({ code: "CSP313", message: `Settings page "${page.id}" declares the section "${section.id}" twice.` });
    }
    segments.add(section.id);
  }
  const subKeys = new Set<string>();
  for (const sub of page.subRoutes ?? []) {
    if (sub.parent !== undefined && !subKeys.has(sub.parent)) {
      throw pluginError({ code: "CSP313", message: `Settings page "${page.id}": sub-route "${sub.path}" names the parent "${sub.parent}", which is not a sub-route declared before it.` });
    }
    subKeys.add(sub.key);
    const clash = subRouteSectionClash({ path: sub.path, sectionIds: [...segments] });
    if (clash !== undefined) {
      throw pluginError({ code: "CSP313", message: `Settings page "${page.id}": ${clash}` });
    }
  }
  return page;
}

/** Declare a section contributed to another plugin's page (by page id). */
export function defineSettingsSection<const C extends ContributedSettingsSection>(
  contribution: C,
): C {
  assertId({ value: contribution.pageId, what: "target page" });
  validateSection({
    section: contribution.section,
    where: contribution.pageId,
  });
  return contribution;
}

// ─── Registry ───────────────────────────────────────────────────────────────

/** A page with its own and contributed sections merged and ordered. */
export interface ResolvedSettingsPage extends SettingsPageDescriptor {
  /** Own sections plus contributions, ordered by `order` then label. */
  sections: readonly SettingsSectionDescriptor[];
}

/**
 * Search keywords a plugin adds to its settings page (or one section of it)
 * at runtime, from data only the backend knows (e.g. the names of the secret
 * stores registered on this instance). Static keywords stay on the
 * descriptor; these are merged in by {@link applySettingsKeywords}.
 */
export const settingsKeywordContributionSchema = z.object({
  pageId: z.string(),
  /** The section the words describe; omitted for the page itself. */
  sectionId: z.string().optional(),
  keywords: z.array(z.string()),
});
export type SettingsKeywordContribution = z.infer<
  typeof settingsKeywordContributionSchema
>;

function mergeKeywords({
  own,
  extra,
}: {
  own: readonly string[] | undefined;
  extra: readonly string[];
}): readonly string[] | undefined {
  if (extra.length === 0) return own;
  const merged = [...(own ?? [])];
  const seen = new Set(merged.map((word) => word.toLowerCase()));
  for (const word of extra) {
    const key = word.trim().toLowerCase();
    if (key === "" || seen.has(key)) continue;
    seen.add(key);
    merged.push(word.trim());
  }
  return merged;
}

/**
 * PURE: the pages with runtime keyword contributions merged into the page or
 * section they name. A contribution for an unknown page or section is
 * ignored; the pages are never mutated.
 */
export function applySettingsKeywords({
  pages,
  contributions,
}: {
  pages: readonly ResolvedSettingsPage[];
  contributions: readonly SettingsKeywordContribution[];
}): ResolvedSettingsPage[] {
  if (contributions.length === 0) return [...pages];
  return pages.map((page) => {
    const forPage = contributions.filter((c) => c.pageId === page.id);
    if (forPage.length === 0) return page;
    return {
      ...page,
      keywords: mergeKeywords({
        own: page.keywords,
        extra: forPage.filter((c) => c.sectionId === undefined).flatMap((c) => c.keywords),
      }),
      sections: page.sections.map((section) => {
        const extra = forPage
          .filter((c) => c.sectionId === section.id)
          .flatMap((c) => c.keywords);
        return extra.length === 0
          ? section
          : { ...section, keywords: mergeKeywords({ own: section.keywords, extra }) };
      }),
    };
  });
}

function byOrderThenLabel<T extends { order?: number; label: Text }>(
  a: T,
  b: T,
): number {
  return (
    (a.order ?? 0) - (b.order ?? 0) ||
    resolveText(a.label).localeCompare(resolveText(b.label))
  );
}

/**
 * Merge pages and contributed sections into one validated, ordered list.
 * Throws on a duplicate page id or a contributed section that collides with
 * an existing section. A contribution to an unknown page is returned in
 * `orphans` (the caller decides whether to warn or fail).
 */
export function buildSettingsRegistry({
  pages,
  sections = [],
}: {
  pages: readonly SettingsPageDescriptor[];
  sections?: readonly ContributedSettingsSection[];
}): {
  pages: ResolvedSettingsPage[];
  orphans: ContributedSettingsSection[];
} {
  const byId = new Map<string, SettingsSectionDescriptor[]>();
  const pageById = new Map<string, SettingsPageDescriptor>();
  for (const page of pages) {
    if (pageById.has(page.id)) {
      throw pluginError({ code: "CSP313", message: `Settings page id "${page.id}" is declared by both "${pageById.get(page.id)?.pluginId}" and "${page.pluginId}".` });
    }
    pageById.set(page.id, page);
    byId.set(page.id, [...page.sections]);
  }
  const orphans: ContributedSettingsSection[] = [];
  for (const contribution of sections) {
    const list = byId.get(contribution.pageId);
    if (!list) {
      orphans.push(contribution);
      continue;
    }
    for (const sub of pageById.get(contribution.pageId)?.subRoutes ?? []) {
      const clash = subRouteSectionClash({
        path: sub.path,
        sectionIds: [contribution.section.id],
      });
      if (clash === undefined) continue;
      throw pluginError({ code: "CSP313", message: `Settings page "${contribution.pageId}", section contributed by "${contribution.pluginId}": ${clash}` });
    }
    if (list.some((s) => s.id === contribution.section.id)) {
      throw pluginError({ code: "CSP313", message: `Settings section "${contribution.pageId}/${contribution.section.id}" contributed by "${contribution.pluginId}" collides with an existing section.` });
    }
    list.push(contribution.section);
  }
  const resolved = pages
    .map((page) => ({
      ...page,
      sections: (byId.get(page.id) ?? []).toSorted(byOrderThenLabel),
    }))
    .toSorted(
      (a, b) =>
        SETTINGS_GROUP_META[a.group].order -
          SETTINGS_GROUP_META[b.group].order || byOrderThenLabel(a, b),
    );
  return { pages: resolved, orphans };
}

/**
 * The pages (and, within them, the sections) a caller may see. A page is
 * visible when ANY of its sections is visible; hidden sections are dropped.
 */
export function filterVisibleSettings({
  pages,
  principal,
}: {
  pages: readonly ResolvedSettingsPage[];
  principal: GatePrincipal;
}): ResolvedSettingsPage[] {
  const visible: ResolvedSettingsPage[] = [];
  for (const page of pages) {
    const sections = page.sections.filter((section) =>
      evaluateGate({ gate: section.gate, principal }),
    );
    if (sections.length > 0) visible.push({ ...page, sections });
  }
  return visible;
}

// ─── Paths ──────────────────────────────────────────────────────────────────

function fillParams({
  path,
  params,
}: {
  path: string;
  params: Record<string, string>;
}): string {
  return path.replaceAll(/:([^/]+)/g, (_, name: string) => {
    const value = params[name];
    if (value === undefined) {
      throw pluginError({ code: "CSP313", message: `resolveSettingsPath: missing param ":${name}"` });
    }
    return encodeURIComponent(value);
  });
}

/**
 * Canonical deep link of a settings page, section, sub-route or field:
 * `/settings/<page>[/<section-or-subroute>][#field-<id>]`.
 */
export function resolveSettingsPath({
  page,
  section,
  subRoute,
  field,
}: {
  page: Pick<SettingsPageDescriptor, "id">;
  section?: string;
  /** A sub-route path (as declared) plus its params. */
  subRoute?: { path: string; params?: Record<string, string> };
  field?: string;
}): string {
  let path = `${SETTINGS_ROOT_PATH}/${page.id}`;
  if (section) {
    path += `/${section}`;
  } else if (subRoute) {
    const filled = fillParams({
      path: subRoute.path,
      params: subRoute.params ?? {},
    });
    path += `/${filled.replace(/^\//, "")}`;
  }
  if (field) path += `#field-${field}`;
  return path;
}

// ─── Fields from a schema ───────────────────────────────────────────────────

/**
 * Derive searchable field descriptors from a zod object schema: one field per
 * top-level property, labeled by its `title` (or `description`, or a
 * humanized key). Keeps search in step with the form the section renders.
 */
export function settingsFieldsFromSchema({
  schema,
  prefix,
}: {
  schema: z.ZodType;
  prefix?: string;
}): SettingsFieldDescriptor[] {
  const json = z.toJSONSchema(schema, { unrepresentable: "any" }) as {
    properties?: Record<string, { title?: string; description?: string }>;
  };
  return Object.entries(json.properties ?? {}).map(([key, prop]) => ({
    id: prefix ? `${prefix}.${key}` : key,
    label: prop.title ?? humanize(key),
    keywords: prop.description ? [prop.description] : undefined,
  }));
}

function humanize(key: string): string {
  const spaced = key
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replaceAll(/[_-]+/g, " ")
    .toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

// ─── Search ─────────────────────────────────────────────────────────────────

export type SettingsSearchMatch = "label" | "keyword" | "field" | "description";

export interface SettingsSearchEntry {
  pageId: string;
  pluginId: string;
  group: SettingsGroup;
  sectionId?: string;
  fieldId?: string;
  /** Display label of the hit (page, section or field). */
  label: string;
  /** `Settings > <Group> > <Page>[ > <Section>]`. */
  breadcrumb: string;
  path: string;
  /** Normalized text per match kind. */
  text: Record<SettingsSearchMatch, string[]>;
}

export interface SettingsSearchHit {
  entry: SettingsSearchEntry;
  score: number;
  match: SettingsSearchMatch;
}

/** Case- and diacritic-insensitive tokenizer. */
export function normalizeSettingsText(value: string): string {
  return value
    .normalize("NFKD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

function tokens(value: string): string[] {
  return normalizeSettingsText(value)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * Where a page is, in words: "Settings > Organization > Secrets". The same
 * steps as its breadcrumb: a group that hangs directly under Settings is a
 * heading of the menu, not a step.
 */
export function settingsPageTrail({
  page,
}: {
  page: Pick<SettingsPageDescriptor, "group" | "label">;
}): string {
  const { label, iaNode } = SETTINGS_GROUP_META[page.group];
  return [
    "Settings",
    ...(iaNode === IaNodes.settings ? [] : [resolveText(label)]),
    resolveText(page.label),
  ].join(" > ");
}

/** Flatten pages, sections and fields into search entries. */
export function buildSettingsSearchIndex({
  pages,
}: {
  pages: readonly ResolvedSettingsPage[];
}): SettingsSearchEntry[] {
  const entries: SettingsSearchEntry[] = [];
  for (const page of pages) {
    const pageLabel = resolveText(page.label);
    const pageCrumb = settingsPageTrail({ page });
    const base = { pageId: page.id, pluginId: page.pluginId, group: page.group };
    const pageEntry: SettingsSearchEntry = {
      ...base,
      label: pageLabel,
      breadcrumb: pageCrumb,
      path: resolveSettingsPath({ page }),
      text: {
        label: [pageLabel],
        keyword: [...(page.keywords ?? [])],
        field: [],
        description: [resolveText(page.description)],
      },
    };
    entries.push(pageEntry);
    for (const section of page.sections) {
      const sectionLabel = resolveText(section.label);
      // A field named like its section IS the section: it is found through
      // the section ("Theme" was listed twice, the field's crumb ending
      // "Theme > Theme", UX re-check M6).
      const ownFields = (section.fields ?? []).filter(
        (field) => !sameLabel({ a: resolveText(field.label), b: sectionLabel }),
      );
      const foldedKeywords = [
        ...(section.keywords ?? []),
        ...(section.fields ?? [])
          .filter((field) => sameLabel({ a: resolveText(field.label), b: sectionLabel }))
          .flatMap((field) => [...(field.keywords ?? [])]),
      ];
      // Likewise a section named like its page IS the page: no second entry
      // and no "Appearance > Appearance" crumb.
      if (sameLabel({ a: sectionLabel, b: pageLabel })) {
        pageEntry.text.keyword.push(...foldedKeywords);
        pageEntry.text.field.push(...ownFields.map((f) => resolveText(f.label)));
        pushFieldEntries({ entries, base, page, sectionId: section.id, crumb: pageCrumb, fields: ownFields });
        continue;
      }
      const sectionCrumb = `${pageCrumb} > ${sectionLabel}`;
      entries.push({
        ...base,
        sectionId: section.id,
        label: sectionLabel,
        breadcrumb: sectionCrumb,
        path: resolveSettingsPath({ page, section: section.id }),
        text: {
          label: [sectionLabel],
          keyword: foldedKeywords,
          field: ownFields.map((f) => resolveText(f.label)),
          description: section.description
            ? [resolveText(section.description)]
            : [],
        },
      });
      pushFieldEntries({ entries, base, page, sectionId: section.id, crumb: sectionCrumb, fields: ownFields });
    }
  }
  return entries;
}

/** Two labels that read the same to a person (case and spacing ignored). */
function sameLabel({ a, b }: { a: string; b: string }): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** One search entry per field of a section, under `crumb`. */
function pushFieldEntries({
  entries,
  base,
  page,
  sectionId,
  crumb,
  fields,
}: {
  entries: SettingsSearchEntry[];
  base: Pick<SettingsSearchEntry, "pageId" | "pluginId" | "group">;
  page: ResolvedSettingsPage;
  sectionId: string;
  crumb: string;
  fields: ReadonlyArray<NonNullable<ResolvedSettingsPage["sections"][number]["fields"]>[number]>;
}): void {
  for (const field of fields) {
    const label = resolveText(field.label);
    entries.push({
      ...base,
      sectionId,
      fieldId: field.id,
      label,
      breadcrumb: `${crumb} > ${label}`,
      path: resolveSettingsPath({ page, section: sectionId, field: field.id }),
      text: {
        label: [label],
        keyword: [...(field.keywords ?? [])],
        field: [],
        description: [],
      },
    });
  }
}

const MATCH_WEIGHT: Record<SettingsSearchMatch, number> = {
  label: 100,
  keyword: 60,
  field: 40,
  description: 20,
};

function matchScore({
  queryTokens,
  texts,
}: {
  queryTokens: string[];
  texts: string[];
}): number {
  if (texts.length === 0) return 0;
  const haystack = texts.flatMap((t) => tokens(t));
  let matched = 0;
  for (const q of queryTokens) {
    if (haystack.some((h) => h.startsWith(q))) matched += 1;
    else return 0; // every query token must match (AND)
  }
  return matched;
}

/**
 * Rank settings entries for a free-text query: label > keyword > field label >
 * description; every query token must prefix-match a word of the same kind.
 * An empty query returns the page entries in registry order.
 */
export function searchSettings({
  index,
  query,
  limit = 20,
}: {
  index: readonly SettingsSearchEntry[];
  query: string;
  limit?: number;
}): SettingsSearchHit[] {
  const queryTokens = tokens(query);
  if (queryTokens.length === 0) {
    return index
      .filter((e) => e.sectionId === undefined)
      .slice(0, limit)
      .map((entry) => ({ entry, score: 0, match: "label" as const }));
  }
  const hits: SettingsSearchHit[] = [];
  for (const entry of index) {
    let best: SettingsSearchHit | undefined;
    for (const kind of ["label", "keyword", "field", "description"] as const) {
      const matched = matchScore({ queryTokens, texts: entry.text[kind] });
      if (matched === 0) continue;
      // Deeper entries (sections, fields) rank slightly below their page for
      // the same match kind so the broadest destination comes first.
      const depth = entry.fieldId ? 2 : entry.sectionId ? 1 : 0;
      const score = MATCH_WEIGHT[kind] + matched - depth;
      if (!best || score > best.score) best = { entry, score, match: kind };
    }
    if (best) hits.push(best);
  }
  return hits
    .toSorted((a, b) => b.score - a.score || a.entry.label.localeCompare(b.entry.label))
    .slice(0, limit);
}

// ---------------------------------------------------------------------------
// RLAC audit (used by `bun run check:manage-capabilities`)
// ---------------------------------------------------------------------------

/** A settings section gate that drifts from backend team scoping. */
export interface SettingsCapabilityGap {
  pluginId: string;
  pageId: string;
  sectionId: string;
  kind: "missing";
  message: string;
}

/**
 * PURE: audit settings descriptors against the backend's team-scopable types.
 * A section gated on a `manage` rule of a team-scopable type must ALSO reveal
 * itself to team-scoped managers: gate on the contract `procedure` it writes
 * with, which derives the team capability itself.
 */
export function auditSettingsCapabilities({
  pages,
  teamScopableTypes,
}: {
  pages: readonly SettingsPageDescriptor[];
  teamScopableTypes: ReadonlySet<string>;
}): SettingsCapabilityGap[] {
  const gaps: SettingsCapabilityGap[] = [];
  for (const page of pages) {
    for (const section of page.sections) {
      for (const gap of auditGateCapabilities({
        gate: section.gate,
        teamScopableTypes,
        where: `settings section "${page.id}/${section.id}"`,
      })) {
        gaps.push({
          pluginId: page.pluginId,
          pageId: page.id,
          sectionId: section.id,
          kind: "missing",
          message: gap.message,
        });
      }
    }
  }
  return gaps;
}

/** A section gate that would reveal an Organization/Platform page to a reader. */
export interface SettingsChangeGateGap {
  pluginId: string;
  pageId: string;
  sectionId: string;
  message: string;
}

/**
 * PURE: audit that every Organization and Platform section is gated on the
 * ability to CHANGE something ("settings show only what you can change").
 * Personal pages are exempt, and so is a `public` section of the Installation
 * group (the version of this installation is for everyone). A section is a gap when its gate would reveal it
 * to a read-only caller (see `auditChangeLevelGate`: a `read`-level rule, a
 * read-only query procedure, a procedure with no rule, `inAnyTeam`,
 * `signedIn` or `public`, unless an `all` pairs it with a change-level
 * clause). Contributed sections are audited against their target page's
 * group, and a sub-route with its own gate is audited like a section. The page
 * gate is the union of its sections, so it is change-level when they all are.
 * Routes placed UNDER a settings page are audited by `auditSettingsTreeRoutes`
 * (frontend-api). Backed by the behavioral visibility tests; this is the drift
 * guard that stops a new page from being gated on a read rule.
 */
export function auditSettingsChangeGates({
  pages,
  contributions = [],
}: {
  pages: readonly SettingsPageDescriptor[];
  contributions?: readonly ContributedSettingsSection[];
}): SettingsChangeGateGap[] {
  const groupByPage = new Map(pages.map((page) => [page.id, page.group]));
  const targets: {
    pluginId: string;
    pageId: string;
    id: string;
    kind: "section" | "sub-route";
    gate: Gate;
  }[] = [
    ...pages.flatMap((page) =>
      page.sections.map((section) => ({
        pluginId: page.pluginId,
        pageId: page.id,
        id: section.id,
        kind: "section" as const,
        gate: section.gate,
      })),
    ),
    ...contributions.map((contribution) => ({
      pluginId: contribution.pluginId,
      pageId: contribution.pageId,
      id: contribution.section.id,
      kind: "section" as const,
      gate: contribution.section.gate,
    })),
    // A sub-route with its own gate (stricter or different from the page's)
    // is a settings page of its own and is held to the same bar.
    ...pages.flatMap((page) =>
      (page.subRoutes ?? []).flatMap((sub) =>
        sub.gate === undefined
          ? []
          : [
              {
                pluginId: page.pluginId,
                pageId: page.id,
                id: sub.path.replace(/^\//, ""),
                kind: "sub-route" as const,
                gate: sub.gate,
              },
            ],
      ),
    ),
  ];
  const gaps: SettingsChangeGateGap[] = [];
  for (const { pluginId, pageId, id, kind, gate } of targets) {
    const group = groupByPage.get(pageId);
    if (group === undefined || group === SettingsGroups.personal) continue;
    // The page about the installation has a tab for everyone, signed in or not.
    if (group === SettingsGroups.installation && "public" in gate) continue;
    const where = `settings ${kind} "${pageId}/${id}"`;
    const problems = auditChangeLevelGate({ gate });
    for (const problem of problems) {
      gaps.push({
        pluginId,
        pageId,
        sectionId: id,
        message: `${where} is ${problem}, so a read-only caller sees it. Organization and Platform settings show only what you can change: gate on the manage-level rule, the contract procedure that writes, or on a right a team can give.`,
      });
    }
  }
  return gaps;
}

/** Narrow an unknown export to a section contributed to another page. */
export function isContributedSettingsSection(
  value: unknown,
): value is ContributedSettingsSection {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.pageId === "string" &&
    typeof v.pluginId === "string" &&
    typeof v.section === "object" &&
    v.section !== null
  );
}

/** Narrow an unknown module export to a settings page descriptor. */
export function isSettingsPageDescriptor(
  value: unknown,
): value is SettingsPageDescriptor {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.pluginId === "string" &&
    typeof v.id === "string" &&
    typeof v.group === "string" &&
    Array.isArray(v.sections)
  );
}
