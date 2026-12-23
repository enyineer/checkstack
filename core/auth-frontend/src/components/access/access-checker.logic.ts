import { requiredMessage } from "@checkstack/common";
import type {
  ExplainAccessInput,
  ExplainAccessOutput,
  ExplainPrincipal,
  ExplainTarget,
} from "@checkstack/auth-common";

export type CheckerPrincipalType = ExplainPrincipal["type"];
export type CheckerTargetKind = "capability" | "object";
export type CheckerAction = "read" | "operate" | "manage" | "share";

/** The access checker's form. Ids are empty strings until picked. */
export interface CheckerForm {
  principalType: CheckerPrincipalType;
  principalId: string;
  targetKind: CheckerTargetKind;
  capabilityId: string;
  objectType: string;
  objectId: string;
  action: CheckerAction;
}

export const CHECKER_PRINCIPAL_LABELS: Record<CheckerPrincipalType, string> = {
  user: "A user",
  application: "An application",
  team: "A team",
  role: "A role",
  guest: "A guest (not signed in)",
};

export const CHECKER_ACTION_LABELS: Record<CheckerAction, string> = {
  read: "See it",
  operate: "Act on it (acknowledge, respond, run)",
  manage: "Change or delete it",
  share: "Share it with other teams",
};

/** Short names for the principal switch and the picker label. */
export const CHECKER_PRINCIPAL_SHORT_LABELS: Record<CheckerPrincipalType, string> = {
  user: "User",
  application: "Application",
  team: "Team",
  role: "Role",
  guest: "Guest",
};

export const EMPTY_CHECKER_FORM: CheckerForm = {
  principalType: "user",
  principalId: "",
  targetKind: "capability",
  capabilityId: "",
  objectType: "",
  objectId: "",
  action: "read",
};

/** What the caller may ask about, from the read rules they hold. */
export interface CheckerPrincipalAvailability {
  user: boolean;
  application: boolean;
  team: boolean;
  role: boolean;
  guest: boolean;
}

/**
 * The principal types the caller may pick. Mirrors `auth.explainAccess`:
 * explaining someone else needs `auth.roles.read` plus the read rule of the
 * principal type; a role or the guest needs only `auth.roles.read`. (Explaining
 * yourself needs nothing and is offered by the access dialog, not this list.)
 */
export function availablePrincipalTypes({
  canReadRoles,
  canReadUsers,
  canReadTeams,
  canListApplications,
}: {
  canReadRoles: boolean;
  canReadUsers: boolean;
  canReadTeams: boolean;
  /** `auth.applications`: needed to list applications to pick one. */
  canListApplications: boolean;
}): CheckerPrincipalAvailability {
  return {
    user: canReadRoles && canReadUsers,
    application: canReadRoles && canReadUsers && canListApplications,
    team: canReadRoles && canReadTeams,
    role: canReadRoles,
    guest: canReadRoles,
  };
}

export type CheckerRequest =
  | { ok: true; input: ExplainAccessInput }
  | { ok: false; missing: string[] };

/** Turn the form into an `explainAccess` input, or list what is still missing. */
export function buildExplainInput({
  form,
}: {
  form: CheckerForm;
}): CheckerRequest {
  const missing: string[] = [];
  if (form.principalType !== "guest" && form.principalId === "") {
    missing.push(`Choose ${CHECKER_PRINCIPAL_LABELS[form.principalType].toLowerCase()}.`);
  }
  let target: ExplainTarget | undefined;
  if (form.targetKind === "capability") {
    if (form.capabilityId === "") missing.push(requiredMessage({ field: "capability", verb: "choose" }));
    else target = { capabilityId: form.capabilityId };
  } else {
    if (form.objectType === "") missing.push(requiredMessage({ field: "type of object", verb: "choose" }));
    if (form.objectId === "") missing.push(requiredMessage({ field: "the object", verb: "choose" }));
    if (form.objectType !== "" && form.objectId !== "") {
      target = {
        objectType: form.objectType,
        objectId: form.objectId,
        action: form.action,
      };
    }
  }
  if (missing.length > 0 || !target) return { ok: false, missing };
  const principal: ExplainPrincipal =
    form.principalType === "guest"
      ? { type: "guest" }
      : { type: form.principalType, id: form.principalId };
  return { ok: true, input: { principal, target } };
}

/** How the verdict reads. */
export interface CheckerResultModel {
  tone: "allowed" | "denied";
  title: string;
  summary: string;
  sources: ExplainAccessOutput["sources"];
  blockers: ExplainAccessOutput["blockers"];
  /** The cheapest fix, when denied. */
  cheapestFix?: string;
  /** Every other way to allow it. */
  otherOptions: { label: string; detail: string }[];
  /** Technical lines (raw rule ids) for the collapsed Advanced section. */
  advanced: string[];
}

/** The verdict as the panel shows it. */
export function buildCheckerResultModel({
  output,
}: {
  output: ExplainAccessOutput;
}): CheckerResultModel {
  const options = output.missing?.options ?? [];
  const cheapest = output.missing?.cheapestFix;
  return {
    tone: output.allowed ? "allowed" : "denied",
    title: output.allowed ? "Allowed" : "Denied",
    summary: output.summary,
    sources: output.sources,
    blockers: output.blockers,
    cheapestFix: cheapest,
    // The first option is the cheapest fix again; list only the others.
    otherOptions: options.length > 1 ? options.slice(1) : [],
    advanced: [
      ...new Set(
        [
          ...output.sources.map((x) => x.advanced),
          ...output.blockers.map((x) => x.advanced),
          ...options.map((x) => x.advanced),
        ].filter((line): line is string => line !== undefined && line !== ""),
      ),
    ],
  };
}

/** A sentence naming what a target asks, for dialogs that prefill it. */
export function describeTarget({
  target,
  capabilityTitle,
  objectName,
  objectTypeLabel,
}: {
  target: ExplainTarget;
  capabilityTitle?: string;
  objectName?: string;
  /** The resource type's display name ("System"); never its qualified id. */
  objectTypeLabel?: string;
}): string {
  if ("capabilityId" in target) {
    // Never the capability id: a neutral phrase when the title is not known.
    return capabilityTitle ? `Hold the capability "${capabilityTitle}"` : "Hold this capability";
  }
  if ("procedure" in target) return `Call ${target.procedure}`;
  const verb: Record<CheckerAction, string> = {
    read: "See",
    operate: "Act on",
    manage: "Change",
    share: "Share",
  };
  const what = objectName ?? "this resource";
  return `${verb[target.action]} ${what}${objectTypeLabel ? ` (${objectTypeLabel})` : ""}`;
}

/**
 * Read an `explainAccess` prefill from a URL query (`?principal=user&id=..&capability=..`
 * or `&objectType=..&objectId=..&action=..`), so links into the checker can name
 * what to check. Unknown values are ignored.
 */
export function formFromSearchParams({
  search,
}: {
  search: URLSearchParams;
}): Partial<CheckerForm> {
  const form: Partial<CheckerForm> = {};
  const principal = search.get("principal");
  if (
    principal === "user" ||
    principal === "application" ||
    principal === "team" ||
    principal === "role" ||
    principal === "guest"
  ) {
    form.principalType = principal;
    const id = search.get("id");
    if (id) form.principalId = id;
  }
  const capability = search.get("capability");
  const objectType = search.get("objectType");
  const objectId = search.get("objectId");
  if (capability) {
    form.targetKind = "capability";
    form.capabilityId = capability;
  } else if (objectType) {
    form.targetKind = "object";
    form.objectType = objectType;
    if (objectId) form.objectId = objectId;
    const action = search.get("action");
    if (
      action === "read" ||
      action === "operate" ||
      action === "manage" ||
      action === "share"
    ) {
      form.action = action;
    }
  }
  return form;
}
