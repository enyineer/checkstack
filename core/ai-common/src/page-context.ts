import { z } from "zod";

/**
 * Page context of an assistant chat turn: what the operator is looking at in
 * the UI when they send a message (the page, its breadcrumb trail, the route
 * params and the objects the page declared). The Assistant panel sends it with
 * each turn so "this system" or "why is this failing?" resolve without the
 * operator naming the object. The backend folds it into the prompt as
 * UNTRUSTED data: it comes from the browser and may hold user-authored labels.
 */

/** Size limits shared by {@link clampPageContext} and the schema. */
export const PAGE_CONTEXT_LIMITS = {
  path: 512,
  routeId: 128,
  label: 200,
  summary: 400,
  trail: 8,
  params: 8,
  paramKey: 64,
  paramValue: 256,
  subjects: 10,
  resourceType: 128,
  id: 256,
} as const;

const L = PAGE_CONTEXT_LIMITS;

/** One object the page is about (a system, an incident, ...). */
export const ChatPageSubjectSchema = z.object({
  /** Qualified resource type, e.g. `catalog.system`. */
  resourceType: z.string().min(1).max(L.resourceType),
  id: z.string().min(1).max(L.id),
  label: z.string().max(L.label).optional(),
  /** Short state line as the page showed it (a hint, not a fact). */
  summary: z.string().max(L.summary).optional(),
});
export type ChatPageSubject = z.infer<typeof ChatPageSubjectSchema>;

/** The page context sent with a chat turn. */
export const ChatPageContextSchema = z.object({
  /** Current pathname, e.g. `/systems/3f2c.../health-checks`. */
  path: z.string().min(1).max(L.path),
  /** Registered route id, e.g. `catalog.systemDetail` (absent on shell pages). */
  routeId: z.string().max(L.routeId).optional(),
  /** Breadcrumb labels, root first, e.g. `["Systems", "checkout-api"]`. */
  trail: z.array(z.string().max(L.label)).max(L.trail).optional(),
  /** Route params of the current page, e.g. `{ systemId: "..." }`. */
  params: z
    .record(z.string().max(L.paramKey), z.string().max(L.paramValue))
    .refine((value) => Object.keys(value).length <= L.params, {
      message: `At most ${L.params} params`,
    })
    .optional(),
  /** Objects the page declared it shows. */
  subjects: z.array(ChatPageSubjectSchema).max(L.subjects).optional(),
});
export type ChatPageContext = z.infer<typeof ChatPageContextSchema>;

/** Loose input shape of {@link clampPageContext} (the shell's page context). */
export interface PageContextInput {
  path: string;
  routeId?: string;
  trail?: readonly string[];
  params?: Readonly<Record<string, string | undefined>>;
  subjects?: readonly {
    resourceType: string;
    id: string;
    label?: string;
    summary?: string;
  }[];
}

const cut = (value: string, max: number): string =>
  value.length > max ? value.slice(0, max) : value;

/**
 * Trim a page context to the schema's limits so a long label or a page with
 * many subjects never makes the chat turn fail validation. Drops empty fields
 * and subjects without an id. Pure; returns `undefined` for an empty path.
 */
export function clampPageContext(
  input: PageContextInput,
): ChatPageContext | undefined {
  const path = cut(input.path.trim(), L.path);
  if (!path) return undefined;
  const trail = (input.trail ?? [])
    .filter((label) => label.trim().length > 0)
    .slice(-L.trail)
    .map((label) => cut(label, L.label));
  const params = Object.fromEntries(
    Object.entries(input.params ?? {})
      .filter(
        (entry): entry is [string, string] =>
          typeof entry[1] === "string" &&
          entry[1].length > 0 &&
          entry[0].length <= L.paramKey,
      )
      .slice(0, L.params)
      .map(([key, value]) => [key, cut(value, L.paramValue)]),
  );
  const subjects = (input.subjects ?? [])
    .filter(
      (subject) =>
        subject.id.length > 0 &&
        subject.id.length <= L.id &&
        subject.resourceType.length > 0 &&
        subject.resourceType.length <= L.resourceType,
    )
    .slice(0, L.subjects)
    .map((subject) => ({
      resourceType: subject.resourceType,
      id: subject.id,
      ...(subject.label ? { label: cut(subject.label, L.label) } : {}),
      ...(subject.summary?.trim()
        ? { summary: cut(subject.summary.trim(), L.summary) }
        : {}),
    }));
  return {
    path,
    ...(input.routeId ? { routeId: cut(input.routeId, L.routeId) } : {}),
    ...(trail.length > 0 ? { trail } : {}),
    ...(Object.keys(params).length > 0 ? { params } : {}),
    ...(subjects.length > 0 ? { subjects } : {}),
  };
}
