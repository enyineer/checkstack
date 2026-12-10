import { z } from "zod";
import {
  isAccessRuleSatisfied,
  type AccessRule,
  type ResourceType,
} from "./access-utils";
import { IaNodes, type IaNodeId } from "./ia";
import { qualifyResourceType } from "./types";
import type { LucideIconName } from "./icons";
import {
  resolveProcedureGate,
  type ProcedureWithMeta,
} from "./procedure-gate";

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

/** The three settings groups. A group is data, never part of the URL. */
export const SettingsGroups = {
  personal: "personal",
  organization: "organization",
  platform: "platform",
} as const;

export type SettingsGroup = (typeof SettingsGroups)[keyof typeof SettingsGroups];

export const settingsGroupSchema = z.enum([
  SettingsGroups.personal,
  SettingsGroups.organization,
  SettingsGroups.platform,
]);

export interface SettingsGroupMeta {
  label: string;
  /** Who the group is for, shown next to its heading. */
  audience: "you" | "managers" | "admins";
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
};

/** Root path of the settings area. */
export const SETTINGS_ROOT_PATH = "/settings";

// ─── Gates ──────────────────────────────────────────────────────────────────

/**
 * Who may see a settings page or section. Clauses are OR-combined: any
 * satisfied clause reveals it. A gate must declare at least one clause.
 *
 * Settings show only what the caller can CHANGE. An Organization or Platform
 * gate therefore names the manage-level rule (or the contract procedure that
 * WRITES), plus the team capability for a team-scopable type; never a
 * read-level rule. A read-only caller sees no such page.
 *
 * Prefer `procedure`: the gate is DERIVED from the contract procedure the
 * section loads (its access rule AND its instanceAccess mode), so the UI can
 * never drift from what the backend enforces (`.claude/rules/rlac.md`).
 */
export interface SettingsGate {
  /** Derive from the contract procedure the section LOADS (preferred). */
  procedure?: ProcedureWithMeta;
  /** A global RBAC rule. */
  accessRule?: AccessRule;
  /** Any of these global RBAC rules. */
  anyAccessRule?: readonly AccessRule[];
  /**
   * Team capability: visible when the caller can create or manage the type
   * (or its parent) through a team grant. REQUIRED next to a `manage`
   * `accessRule` of a team-scopable type (checked by
   * `bun run check:manage-capabilities`).
   */
  manageCapability?: { objectType: ResourceType; parentType?: ResourceType };
  /** Any signed-in caller (personal pages). */
  requiresAuth?: boolean;
  /** Any member of at least one team. Read-only: prefer `managesAnyTeam`. */
  inAnyTeam?: boolean;
  /**
   * The caller manages at least one team (a team manager), so they can change
   * their team's members (e.g. Teams and access > Teams).
   */
  managesAnyTeam?: boolean;
  /** Everyone, signed in or not (e.g. Appearance on anonymous instances). */
  anonymous?: boolean;
}

/** The caller facts a gate is evaluated against. */
export interface SettingsPrincipal {
  isAuthenticated: boolean;
  /** Fully-qualified granted access-rule ids (`*` for admins). */
  accessRules: readonly string[];
  isInAnyTeam: boolean;
  /** The caller is a manager of at least one team (not just a member). */
  managesAnyTeam: boolean;
  /**
   * Qualified resource types the caller can create or manage through a team
   * grant (the `auth.myManageableTypes` result).
   */
  manageableTypes: ReadonlySet<string>;
}

function hasAnyClause(gate: SettingsGate): boolean {
  return (
    gate.procedure !== undefined ||
    gate.accessRule !== undefined ||
    (gate.anyAccessRule !== undefined && gate.anyAccessRule.length > 0) ||
    gate.manageCapability !== undefined ||
    gate.requiresAuth === true ||
    gate.inAnyTeam === true ||
    gate.managesAnyTeam === true ||
    gate.anonymous === true
  );
}

function procedureGateSatisfied({
  procedure,
  principal,
}: {
  procedure: ProcedureWithMeta;
  principal: SettingsPrincipal;
}): boolean {
  const meta = procedure["~orpc"].meta;
  const needsAuth =
    meta.userType !== "public" && meta.userType !== "anonymous";
  if (needsAuth && !principal.isAuthenticated) return false;
  if (meta.access.length === 0) {
    // A procedure with no rule is reachable by every caller its userType
    // admits (e.g. a self-service, user-scoped read).
    return true;
  }
  const gate = resolveProcedureGate({ procedure });
  const ruleHeld =
    isAccessRuleSatisfied(principal.accessRules, gate.accessRule) ||
    (gate.parentAccessRule !== undefined &&
      isAccessRuleSatisfied(principal.accessRules, gate.parentAccessRule));
  if (ruleHeld) return true;
  if (gate.kind === "global") return false;
  // Every team-scoped mode (idParam, create, type-scoped, open) reveals the
  // surface to a caller holding a team grant on the type (or its parent).
  if (principal.manageableTypes.has(gate.objectType)) return true;
  if (gate.parentType && principal.manageableTypes.has(gate.parentType)) {
    return true;
  }
  return (gate.alsoAcceptCreatorOf ?? []).some((t) =>
    principal.manageableTypes.has(t),
  );
}

/**
 * PURE: is a settings gate satisfied for this caller? Mirrors the route guard
 * and sidebar logic so a settings page is visible exactly when the caller can
 * use it.
 */
export function evaluateSettingsGate({
  gate,
  principal,
}: {
  gate: SettingsGate;
  principal: SettingsPrincipal;
}): boolean {
  if (gate.anonymous) return true;
  if (gate.requiresAuth && principal.isAuthenticated) return true;
  if (gate.inAnyTeam && principal.isAuthenticated && principal.isInAnyTeam) {
    return true;
  }
  if (
    gate.managesAnyTeam &&
    principal.isAuthenticated &&
    principal.managesAnyTeam
  ) {
    return true;
  }
  if (
    gate.accessRule &&
    isAccessRuleSatisfied(principal.accessRules, gate.accessRule)
  ) {
    return true;
  }
  if (
    gate.anyAccessRule?.some((rule) =>
      isAccessRuleSatisfied(principal.accessRules, rule),
    )
  ) {
    return true;
  }
  if (gate.manageCapability && principal.isAuthenticated) {
    const { objectType, parentType } = gate.manageCapability;
    if (principal.manageableTypes.has(objectType)) return true;
    if (parentType && principal.manageableTypes.has(parentType)) return true;
  }
  if (
    gate.procedure &&
    procedureGateSatisfied({ procedure: gate.procedure, principal })
  ) {
    return true;
  }
  return false;
}

// ─── Descriptors ────────────────────────────────────────────────────────────

/** A searchable field of a section; deep-linked with `#field-<id>`. */
export interface SettingsFieldDescriptor {
  id: string;
  label: string;
  keywords?: readonly string[];
}

export interface SettingsSectionDescriptor {
  /** URL segment: `/settings/<page>/<section>`. Kebab case. */
  id: string;
  label: string;
  description?: string;
  keywords?: readonly string[];
  fields?: readonly SettingsFieldDescriptor[];
  gate: SettingsGate;
  /**
   * AI tools that read or change this section, as `<pluginId>.<procedure>`
   * names (e.g. `secrets.listSecrets`). Returned by `command.findSettings` so
   * an agent goes straight to the right tool; validated by
   * `bun run check:ai-surface`.
   */
  aiTools?: readonly string[];
  order?: number;
}

export interface SettingsPageDescriptor {
  /** Owning plugin id. */
  pluginId: string;
  /** Page id: the URL segment `/settings/<id>`. Unique across the registry. */
  id: string;
  group: SettingsGroup;
  /** Sentence case. */
  label: string;
  /** One line shown under the page title and in search results. */
  description: string;
  iconName: LucideIconName;
  keywords?: readonly string[];
  order?: number;
  sections: readonly SettingsSectionDescriptor[];
  /** Explicit sub-routes rendered by the page (`:param` segments allowed). */
  subRoutes?: readonly { path: string; label: string }[];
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
    throw new Error(
      `Invalid settings ${what} id "${value}": use lowercase kebab case (e.g. "notification-routing").`,
    );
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
  if (!hasAnyClause(section.gate)) {
    throw new Error(
      `Settings section "${where}/${section.id}" declares an empty gate: add at least one clause (procedure, accessRule, manageCapability, requiresAuth, inAnyTeam, managesAnyTeam or anonymous).`,
    );
  }
  const fieldIds = new Set<string>();
  for (const field of section.fields ?? []) {
    assertId({
      value: field.id,
      what: `field (${where}/${section.id})`,
      regex: FIELD_ID_REGEX,
    });
    if (fieldIds.has(field.id)) {
      throw new Error(
        `Settings section "${where}/${section.id}" declares the field "${field.id}" twice.`,
      );
    }
    fieldIds.add(field.id);
  }
  for (const tool of section.aiTools ?? []) {
    if (!/^[a-z0-9-]+\.[a-zA-Z0-9_]+$/.test(tool)) {
      throw new Error(
        `Settings section "${where}/${section.id}" names the AI tool "${tool}": use "<pluginId>.<procedure>".`,
      );
    }
  }
}

/**
 * Declare a settings page. Validates ids, gates and the shared section /
 * sub-route namespace, and returns the descriptor unchanged.
 */
export function defineSettingsPage(
  page: SettingsPageDescriptor,
): SettingsPageDescriptor {
  assertId({ value: page.id, what: "page" });
  settingsGroupSchema.parse(page.group);
  const segments = new Set<string>();
  for (const section of page.sections) {
    validateSection({ section, where: page.id });
    if (segments.has(section.id)) {
      throw new Error(
        `Settings page "${page.id}" declares the section "${section.id}" twice.`,
      );
    }
    segments.add(section.id);
  }
  for (const sub of page.subRoutes ?? []) {
    const head = sub.path.replace(/^\//, "").split("/")[0] ?? "";
    if (!head.startsWith(":") && segments.has(head)) {
      throw new Error(
        `Settings page "${page.id}": sub-route "${sub.path}" collides with the section "${head}" (sections and sub-routes share one namespace).`,
      );
    }
  }
  return page;
}

/** Declare a section contributed to another plugin's page (by page id). */
export function defineSettingsSection(
  contribution: ContributedSettingsSection,
): ContributedSettingsSection {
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

function byOrderThenLabel<T extends { order?: number; label: string }>(
  a: T,
  b: T,
): number {
  return (a.order ?? 0) - (b.order ?? 0) || a.label.localeCompare(b.label);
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
      throw new Error(
        `Settings page id "${page.id}" is declared by both "${pageById.get(page.id)?.pluginId}" and "${page.pluginId}".`,
      );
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
    if (list.some((s) => s.id === contribution.section.id)) {
      throw new Error(
        `Settings section "${contribution.pageId}/${contribution.section.id}" contributed by "${contribution.pluginId}" collides with an existing section.`,
      );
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
  principal: SettingsPrincipal;
}): ResolvedSettingsPage[] {
  const visible: ResolvedSettingsPage[] = [];
  for (const page of pages) {
    const sections = page.sections.filter((section) =>
      evaluateSettingsGate({ gate: section.gate, principal }),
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
      throw new Error(`resolveSettingsPath: missing param ":${name}"`);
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
 * top-level property, labelled by its `title` (or `description`, or a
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
  /** `Settings / <Group> / <Page>[ / <Section>]`. */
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

/** Flatten pages, sections and fields into search entries. */
export function buildSettingsSearchIndex({
  pages,
}: {
  pages: readonly ResolvedSettingsPage[];
}): SettingsSearchEntry[] {
  const entries: SettingsSearchEntry[] = [];
  for (const page of pages) {
    const groupLabel = SETTINGS_GROUP_META[page.group].label;
    const pageCrumb = `Settings / ${groupLabel} / ${page.label}`;
    const base = { pageId: page.id, pluginId: page.pluginId, group: page.group };
    entries.push({
      ...base,
      label: page.label,
      breadcrumb: pageCrumb,
      path: resolveSettingsPath({ page }),
      text: {
        label: [page.label],
        keyword: [...(page.keywords ?? [])],
        field: [],
        description: [page.description],
      },
    });
    for (const section of page.sections) {
      const sectionCrumb = `${pageCrumb} / ${section.label}`;
      entries.push({
        ...base,
        sectionId: section.id,
        label: section.label,
        breadcrumb: sectionCrumb,
        path: resolveSettingsPath({ page, section: section.id }),
        text: {
          label: [section.label],
          keyword: [...(section.keywords ?? [])],
          field: (section.fields ?? []).map((f) => f.label),
          description: section.description ? [section.description] : [],
        },
      });
      for (const field of section.fields ?? []) {
        entries.push({
          ...base,
          sectionId: section.id,
          fieldId: field.id,
          label: field.label,
          breadcrumb: `${sectionCrumb} > ${field.label}`,
          path: resolveSettingsPath({
            page,
            section: section.id,
            field: field.id,
          }),
          text: {
            label: [field.label],
            keyword: [...(field.keywords ?? [])],
            field: [],
            description: [],
          },
        });
      }
    }
  }
  return entries;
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
  kind: "missing" | "mismatch";
  message: string;
}

/**
 * PURE: audit settings descriptors against the backend's team-scopable types.
 * A section gated on a `manage` rule of a team-scopable type must ALSO reveal
 * itself to team-scoped managers: either through a contract `procedure` gate
 * (which derives the team capability itself) or a `manageCapability` naming
 * that type. A `manageCapability` naming a different type is a mismatch.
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
      const { gate } = section;
      const rules = [
        ...(gate.accessRule ? [gate.accessRule] : []),
        ...(gate.anyAccessRule ?? []),
      ];
      for (const rule of rules) {
        if (rule.level !== "manage") continue;
        const type = qualifyResourceType(rule.pluginId, rule.resource);
        if (!teamScopableTypes.has(type)) continue;
        const where = `settings section "${page.id}/${section.id}"`;
        if (gate.manageCapability) {
          const declared = gate.manageCapability.objectType as string;
          const parent = gate.manageCapability.parentType as string | undefined;
          if (declared !== type && parent !== type) {
            gaps.push({
              pluginId: page.pluginId,
              pageId: page.id,
              sectionId: section.id,
              kind: "mismatch",
              message: `${where} is gated on "${rule.pluginId}.${rule.id}" (${type}) but its manageCapability names "${declared}".`,
            });
          }
          continue;
        }
        if (gate.procedure) continue;
        gaps.push({
          pluginId: page.pluginId,
          pageId: page.id,
          sectionId: section.id,
          kind: "missing",
          message: `${where} is gated on the team-scopable manage rule "${rule.pluginId}.${rule.id}" (${type}) without a procedure gate or manageCapability, so team-scoped managers never see it. Add manageCapability: { objectType: <${type} constant> } or gate on the contract procedure.`,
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
 * Personal pages are exempt. A section is a gap when any clause of its gate
 * would reveal it to a read-only caller: a `read`-level rule, a procedure whose
 * rule is read-level or absent, member-level `inAnyTeam`, `requiresAuth` or
 * `anonymous`. Contributed sections are audited against their target page's
 * group. Backed by the behavioral visibility tests; this is the drift guard
 * that stops a new page from being gated on a read rule.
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
    section: SettingsSectionDescriptor;
  }[] = [
    ...pages.flatMap((page) =>
      page.sections.map((section) => ({
        pluginId: page.pluginId,
        pageId: page.id,
        section,
      })),
    ),
    ...contributions.map((contribution) => ({
      pluginId: contribution.pluginId,
      pageId: contribution.pageId,
      section: contribution.section,
    })),
  ];
  const gaps: SettingsChangeGateGap[] = [];
  for (const { pluginId, pageId, section } of targets) {
    const group = groupByPage.get(pageId);
    if (group === undefined || group === SettingsGroups.personal) continue;
    const { gate } = section;
    const where = `settings section "${pageId}/${section.id}"`;
    const problems: string[] = [];
    for (const rule of [
      ...(gate.accessRule ? [gate.accessRule] : []),
      ...(gate.anyAccessRule ?? []),
    ]) {
      if (rule.level === "read") {
        problems.push(
          `gated on the read-level rule "${rule.pluginId}.${rule.id}"`,
        );
      }
    }
    if (gate.procedure) {
      const meta = gate.procedure["~orpc"].meta;
      if (meta.access.length === 0) {
        problems.push("gated on a procedure with no access rule (open to everyone)");
      } else {
        const resolved = resolveProcedureGate({ procedure: gate.procedure });
        if (resolved.accessRule.level === "read") {
          problems.push(
            `gated on a procedure whose rule "${resolved.accessRule.pluginId}.${resolved.accessRule.id}" is read-level`,
          );
        }
      }
    }
    if (gate.inAnyTeam) problems.push("gated on team membership (inAnyTeam)");
    if (gate.requiresAuth) problems.push("gated on requiresAuth");
    if (gate.anonymous) problems.push("gated on anonymous");
    for (const problem of problems) {
      gaps.push({
        pluginId,
        pageId,
        sectionId: section.id,
        message: `${where} is ${problem}, so a read-only caller sees it. Organization and Platform settings show only what you can change: gate on the manage-level rule, the contract procedure that writes, or a team capability.`,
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
