/**
 * Access-mode descriptor registry.
 *
 * Every `instanceAccess` mode is described ONCE here so the API documentation can
 * render each endpoint's real authorization automatically. The descriptor table
 * is keyed by the `by` discriminant of {@link InstanceAccess}, so a new mode is a
 * COMPILE-TIME error until it is described here.
 *
 * This module is PURE (no I/O). Runtime ENFORCEMENT lives in `autoAuthMiddleware`
 * and boot VALIDATION in `validateContractInstanceAccess`.
 */
import {
  teamActionForLevel,
  type AccessRule,
  type InstanceAccess,
  type InstanceAccessMode,
  type TeamAccessAction,
} from "./access-utils";
import { qualifyResourceType } from "./types";

/** One rendered instance-authorization clause for the API docs. */
export interface AuthzClause {
  mode: InstanceAccessMode;
  /** Human-readable fragment, phrased to follow "Allowed if you ... OR ". */
  text: string;
  /** Structured facts for machine consumers of `x-orpc-meta.authorization`. */
  facts: Record<string, unknown>;
}

/** Context a descriptor needs to render its clause for ONE access rule. */
export interface AccessModeDescribeContext {
  /** Fully-qualified id of the endpoint's access rule, e.g. "catalog.system.read". */
  qualifiedRuleId: string;
  /** Fully-qualified resource type of the rule, e.g. "catalog.system". */
  qualifiedResourceType: string;
  /** The rule's own level. */
  action: TeamAccessAction;
}

/** Extract the variant of {@link InstanceAccess} for one `by`. */
type ModeOf<K extends InstanceAccessMode> = Extract<InstanceAccess, { by: K }>;

export interface AccessModeDescriptor<K extends InstanceAccessMode> {
  by: K;
  /**
   * Render this mode's clause for a given rule + config, or `null` when the mode
   * contributes no instance clause (only `global`, the opt-out, does that).
   */
  describe(config: ModeOf<K>, ctx: AccessModeDescribeContext): AuthzClause | null;
}

const clause = (
  mode: InstanceAccessMode,
  text: string,
  facts: Record<string, unknown>,
): AuthzClause => ({ mode, text, facts });

/**
 * Descriptor per mode. The mapped type is exhaustive over `by`, so a new mode is
 * a typecheck error until described here.
 */
export const ACCESS_MODE_DESCRIPTORS: {
  [K in InstanceAccessMode]: AccessModeDescriptor<K>;
} = {
  global: {
    by: "global",
    // The deliberate opt-out: no instance dimension, only the global rule.
    describe: () => null,
  },
  id: {
    by: "id",
    describe: (cfg, ctx) =>
      clause(
        "id",
        `you hold a team ${ctx.action} grant on the ${ctx.qualifiedResourceType} identified by \`${cfg.idParam}\``,
        { resourceType: ctx.qualifiedResourceType, action: ctx.action, idParam: cfg.idParam },
      ),
  },
  listFilter: {
    by: "listFilter",
    describe: (_cfg, ctx) =>
      clause(
        "listFilter",
        `the list is scoped in the database to the ${ctx.qualifiedResourceType} you can ${ctx.action} (globally or via a team grant), before pagination`,
        { resourceType: ctx.qualifiedResourceType, action: ctx.action, filter: true, queryLevel: true },
      ),
  },
  record: {
    by: "record",
    describe: (cfg, ctx) =>
      clause(
        "record",
        `the \`${cfg.key}\` record is returned only if you can ${ctx.action} that ${ctx.qualifiedResourceType} (globally or via a team grant)`,
        { resourceType: ctx.qualifiedResourceType, action: ctx.action, recordKey: cfg.key, filter: true },
      ),
  },
  create: {
    by: "create",
    describe: (cfg, ctx) => {
      const parts = [`a team create-capability grant for ${ctx.qualifiedResourceType}`];
      if (cfg.parent) {
        parts.push(
          `a team role satisfying the rule's level (${ctx.action}) on the parent ${cfg.parent.type} identified by \`${cfg.parent.idParam}\``,
        );
      }
      if (cfg.alsoAcceptCreatorOf?.length) {
        parts.push(
          `a create-capability grant on a sibling type (${cfg.alsoAcceptCreatorOf.join(", ")})`,
        );
      }
      return clause("create", `you have ${parts.join(", or ")}`, {
        resourceType: ctx.qualifiedResourceType,
        parent: cfg.parent ?? null,
        alsoAcceptCreatorOf: cfg.alsoAcceptCreatorOf ?? [],
      });
    },
  },
  parent: {
    by: "parent",
    describe: (cfg) => {
      const action = cfg.action ?? "read";
      return clause(
        "parent",
        `you can ${action} the parent ${cfg.type} identified by \`${cfg.idParam}\` (globally or via a team grant on the parent)`,
        { parentResourceType: cfg.type, action, idParam: cfg.idParam, recordKey: null },
      );
    },
  },
  parentRecord: {
    by: "parentRecord",
    describe: (cfg) => {
      const action = cfg.action ?? "read";
      return clause(
        "parentRecord",
        `you can ${action} the parent ${cfg.type} identified by \`${cfg.key}\` (globally or via a team grant on the parent)`,
        { parentResourceType: cfg.type, action, idParam: null, recordKey: cfg.key },
      );
    },
  },
  bulk: {
    by: "bulk",
    describe: (cfg, ctx) =>
      clause(
        "bulk",
        `each id in \`${cfg.idsParam}\` is authorized independently - the operation applies only to the ${ctx.qualifiedResourceType} you can ${ctx.action} (globally or via a team grant); others are reported as forbidden`,
        { resourceType: ctx.qualifiedResourceType, action: ctx.action, idsParam: cfg.idsParam, partition: true },
      ),
  },
  type: {
    by: "type",
    describe: (cfg, ctx) => {
      const action = cfg.action ?? ctx.action;
      return clause(
        "type",
        `you hold ANY team grant for ${ctx.qualifiedResourceType} (a viewer/editor/owner grant on any instance, or a create-capability grant)`,
        { resourceType: ctx.qualifiedResourceType, action },
      );
    },
  },
  object: {
    by: "object",
    describe: (cfg) => {
      const action = cfg.action ?? "manage";
      return clause(
        "object",
        `you can ${action} the object identified by \`${cfg.typeParam}\`/\`${cfg.idParam}\` (its own \`<type>.${action === "share" ? "manage" : action}\` rule, or a team role satisfying ${action} on it); team-private objects require a team grant`,
        { typeParam: cfg.typeParam, idParam: cfg.idParam, action, dynamicType: true },
      );
    },
  },
};

/** Render the clause for any {@link InstanceAccess} (dispatches on `by`). */
export function describeInstanceAccess(
  config: InstanceAccess,
  ctx: AccessModeDescribeContext,
): AuthzClause | null {
  const descriptor = ACCESS_MODE_DESCRIPTORS[config.by] as AccessModeDescriptor<
    typeof config.by
  >;
  return (
    descriptor.describe as (c: InstanceAccess, x: AccessModeDescribeContext) => AuthzClause | null
  )(config, ctx);
}

/** The subset of a procedure's metadata this module reads. */
export interface AuthorizableMeta {
  userType?: string;
  access?: AccessRule[];
  /** Contract-level override applied to every access rule (bulk / objectRef). */
  instanceAccess?: InstanceAccess;
  /**
   * Prose authorization note for HANDLER-enforced authz that no declarative mode
   * can express (rendered as an instance clause). See `ProcedureMetadata`.
   */
  accessNote?: { summary: string };
  /** Refused for delegated credentials. See `ProcedureMetadata.interactiveOnly`. */
  interactiveOnly?: true;
}

/** A procedure's full authorization model, derived purely from its metadata. */
export interface AuthorizationSpec {
  /** Principal requirement (userType), e.g. "authenticated" | "public" | "service". */
  authentication: string;
  /** Global rule ids that satisfy access on their own (the OR-override side). */
  globalRules: string[];
  /** Instance-scoping clauses (team grants, per-object, parent, ...) - MIDDLEWARE-enforced. */
  instance: AuthzClause[];
  /**
   * An ADDITIONAL rule enforced in the handler (not by the middleware) that no
   * declarative mode can express - authored prose, backed by behavioral tests
   * (see `ProcedureMetadata.accessNote`). Distinguished from `instance` because
   * it is not machine-derived from a mode.
   */
  handlerNote?: string;
  /** Set when only the user's own signed-in session may call it (no access tokens). */
  interactiveOnly?: true;
  /** One rendered paragraph for the OpenAPI operation description. */
  summary: string;
}

/**
 * Derive the {@link AuthorizationSpec} for a procedure from its contract
 * metadata - the SAME inputs `autoAuthMiddleware` enforces, so the doc cannot
 * drift from the rule. Mirrors the middleware's model: a rule with no scoping
 * mode (or `global: true`) is a hard global requirement; a rule WITH a mode makes
 * its qualified id the global OR-override and adds the mode's instance clause.
 */
export function buildAuthorizationSpec(
  meta: AuthorizableMeta,
  pluginId: string,
): AuthorizationSpec {
  const authentication = meta.userType ?? "authenticated";
  const globalRules: string[] = [];
  const instance: AuthzClause[] = [];

  for (const rule of meta.access ?? []) {
    const effective = meta.instanceAccess;
    const qualifiedRuleId = rule.qualifiedId;
    const qualifiedResourceType = qualifyResourceType({ pluginId, resource: rule.resource });

    // Holding the rule's own global grant always satisfies access.
    if (!globalRules.includes(qualifiedRuleId)) globalRules.push(qualifiedRuleId);

    if (!effective || effective.by === "global") continue;

    const c = describeInstanceAccess(effective, {
      qualifiedRuleId,
      qualifiedResourceType,
      action: teamActionForLevel({ level: rule.level }),
    });
    if (c) instance.push(c);
  }

  const handlerNote = meta.accessNote?.summary;
  const { interactiveOnly } = meta;

  return {
    authentication,
    globalRules,
    instance,
    ...(handlerNote ? { handlerNote } : {}),
    ...(interactiveOnly ? { interactiveOnly } : {}),
    summary: renderSummary({
      authentication,
      globalRules,
      instance,
      handlerNote,
      interactiveOnly,
    }),
  };
}

function renderSummary({
  authentication,
  globalRules,
  instance,
  handlerNote,
  interactiveOnly,
}: Omit<AuthorizationSpec, "summary">): string {
  const authSentence =
    authentication === "anonymous"
      ? "No authentication required."
      : authentication === "public"
        ? "Open to anyone; authenticated callers additionally get their own grants."
        : authentication === "service"
          ? "For trusted service-to-service callers."
          : authentication === "user"
            ? "Requires an authenticated user."
            : "Requires an authenticated user or application.";

  const interactiveSentence = interactiveOnly
    ? " Only from your own signed-in session: personal access tokens and connected apps are refused."
    : "";
  const noteSentence =
    interactiveSentence +
    (handlerNote ? ` Additional handler-enforced rule: ${handlerNote}` : "");

  if (globalRules.length === 0 && instance.length === 0) {
    return `${authSentence} No additional access rule.${noteSentence}`;
  }

  const options: string[] = [];
  if (globalRules.length > 0) {
    options.push(`you hold ${globalRules.map((r) => `\`${r}\``).join(" or ")}`);
  }
  for (const c of instance) options.push(c.text);

  return `${authSentence} Allowed if ${options.join(", or ")}.${noteSentence}`;
}
