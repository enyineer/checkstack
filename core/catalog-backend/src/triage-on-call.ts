import { resolveRoute } from "@checkstack/common";
import { catalogAccess, catalogRoutes } from "@checkstack/catalog-common";
import {
  filterAccessibleIds,
  type SystemAccessResolver,
  type TriageTaskDraft,
  type TriageTaskSource,
} from "@checkstack/triage-backend";
import { SYSTEM_OBJECT_TYPE } from "./triage-scope";

/** Source id of the catalog's on-call tasks. */
export const CATALOG_ON_CALL_SOURCE_ID = "catalog";

/** A system contact of the signed-in user whose label names an on-call role. */
export interface OnCallAssignment {
  systemId: string;
  systemName: string;
  /** The contact's label as written ("On-Call", "Primary on call"). */
  label: string;
}

/** Durable reads the on-call source needs (the catalog's contact tables). */
export interface OnCallReader {
  /** Every contact row of this user, joined with its system name. */
  listUserContacts(args: { userId: string }): Promise<
    Array<{ systemId: string; systemName: string; label: string | null }>
  >;
}

const ON_CALL_LABEL = /\bon[\s-]?call\b/i;

/** True when a contact label names an on-call role ("On-Call", "Primary on call"). */
export function isOnCallLabel({ label }: { label: string | null }): boolean {
  return label !== null && ON_CALL_LABEL.test(label);
}

/**
 * Pure: the on-call assignments of a user's contacts, restricted to the
 * systems in scope (`null` = any), sorted by system name.
 */
export function deriveOnCallAssignments({
  contacts,
  systemIds,
}: {
  contacts: Array<{ systemId: string; systemName: string; label: string | null }>;
  systemIds: string[] | null;
}): OnCallAssignment[] {
  const inScope = systemIds ? new Set(systemIds) : null;
  return contacts
    .filter((c) => isOnCallLabel({ label: c.label }))
    .filter((c) => !inScope || inScope.has(c.systemId))
    .map((c) => ({
      systemId: c.systemId,
      systemName: c.systemName,
      label: c.label ?? "On-call",
    }))
    .toSorted((a, b) => a.systemName.localeCompare(b.systemName));
}

/** Pure: one `on_call` task per assignment. */
export function onCallTasks({
  assignments,
}: {
  assignments: OnCallAssignment[];
}): TriageTaskDraft[] {
  return assignments.map((a) => ({
    localId: `on-call:${a.systemId}`,
    kind: "on_call",
    title: `You are on call for ${a.systemName}`,
    detail: a.label,
    systemId: a.systemId,
    href: resolveRoute(catalogRoutes.routes.systemDetail, {
      systemId: a.systemId,
    }),
  }));
}

/**
 * "My tasks" source: the systems whose on-call contact is the signed-in user
 * (a user contact labelled "On-Call"). Only user principals have contacts.
 * The systems must also be readable by the user (global rule or team grant).
 */
export function createOnCallTaskSource({
  reader,
  resolver,
}: {
  reader: OnCallReader;
  resolver: SystemAccessResolver;
}): TriageTaskSource {
  return {
    sourceId: CATALOG_ON_CALL_SOURCE_ID,
    title: "On-call contacts",
    readForPrincipal: async ({ principal, systemIds }) => {
      if (principal.type !== "user") return { accessible: true, tasks: [] };
      const assignments = deriveOnCallAssignments({
        contacts: await reader.listUserContacts({ userId: principal.id }),
        systemIds,
      });
      if (assignments.length === 0) return { accessible: true, tasks: [] };
      const { accessible, ids } = await filterAccessibleIds({
        principal,
        accessRule: catalogAccess.system.read,
        resourceType: SYSTEM_OBJECT_TYPE,
        ids: assignments.map((a) => a.systemId),
        resolver,
      });
      const allowed = new Set(ids);
      return {
        accessible,
        tasks: onCallTasks({
          assignments: assignments.filter((a) => allowed.has(a.systemId)),
        }),
      };
    },
  };
}
