/**
 * Custom ESLint rule: no-unmanaged-entity-state
 *
 * Backstop enforcement for the reactive automation engine (plan §6.4, §15.6).
 * Entity state must flow through `defineEntity` (the `automation.entity`
 * extension point) so it is reactive, diffed, and woven into the wake-index /
 * scope-projection pipeline. This rule is the *lint backstop* layer — the
 * primary enforcement is structural (the `ENTITY_CHANGED` hook is internal to
 * automation-backend and never exported). It informs, it does NOT block:
 * severity is wired as `warn` in `eslint.config.mjs`, never `error`, because a
 * hook id that merely LOOKS like an entity change may be a legitimate
 * lifecycle signal.
 *
 * It flags, inside a backend plugin (`core/*-backend` / `plugins/*-backend`),
 * a `defineHook(...)` call whose local hook id matches the removed-hook naming
 * shape (`*.created` / `*.updated` / `*.deleted` / `*.changed` /
 * `*.resolved`). These are entity-change-ish hooks that should become an
 * entity's auto-emitted change events via `defineEntity` (plan §9, §4.3).
 *
 * Option: `allowedHookIds: string[]`, full hook ids exempt from the naming-shape
 * check (lifecycle / config-change signals that are not entity changes).
 */

// The removed-hook naming shape (plan §15.6): the id ends in one of the
// entity-change words, alone or after a `.` or `_` separator. The separator
// alternation catches the real-world `*.health_changed` variant (plan §9)
// alongside the canonical `*.created` / `*.updated` / `*.deleted` /
// `*.changed` / `*.resolved` shapes.
const HOOK_NAMING_SHAPE =
  /(?:^|[._])(created|updated|deleted|changed|resolved)$/;

/** Only fire inside a backend plugin's source tree. */
const BACKEND_PLUGIN_REGEX =
  /(?:^|[\\/])(?:core|plugins)[\\/]([^\\/]*)-backend[\\/]src[\\/]/;

/** @type {import("eslint").Rule.RuleModule} */
export const noUnmanagedEntityState = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Flag entity-change-ish hooks; entity state must flow through defineEntity (reactive automation engine §6.4, §15.6).",
      recommended: false,
    },
    messages: {
      changeHook:
        "Hook id '{{hookId}}' matches the entity-change naming shape ('*.created/.updated/.deleted/.changed/.resolved'). Entity state changes should be emitted via the entity's auto-emitted change events — declare the entity with defineEntity (automation.entity extension point) instead of a manual defineHook. If this is intentionally NOT a reactive entity, add its id to this rule's 'allowedHookIds' option.",
    },
    schema: [
      {
        type: "object",
        properties: {
          allowedHookIds: {
            type: "array",
            items: { type: "string" },
          },
        },
        additionalProperties: false,
      },
    ],
  },

  create(context) {
    const filePath = context.filename || context.getFilename();

    // Structural scope: only backend plugin source. Outside it there are no
    // entity hooks to migrate.
    const pluginId = BACKEND_PLUGIN_REGEX.exec(filePath)?.[1];
    if (pluginId === undefined) {
      return {};
    }

    const options = context.options[0] ?? {};
    // `new Set(undefined)` yields an empty set, so the option may be absent.
    const allowedHookIds = new Set(options.allowedHookIds);

    return {
      // (a) defineHook({ plugin, id: "<local id>", ... }) with a removed-hook naming shape.
      CallExpression(node) {
        const callee = node.callee;
        const isDefineHook =
          (callee.type === "Identifier" && callee.name === "defineHook") ||
          (callee.type === "MemberExpression" &&
            !callee.computed &&
            callee.property.type === "Identifier" &&
            callee.property.name === "defineHook");

        if (isDefineHook) {
          const spec = node.arguments[0];
          const idProp =
            spec?.type === "ObjectExpression"
              ? spec.properties.find(
                  (property) =>
                    property.type === "Property" &&
                    !property.computed &&
                    property.key.type === "Identifier" &&
                    property.key.name === "id",
                )
              : undefined;
          const idArg = idProp?.value;
          if (idArg?.type === "Literal" && typeof idArg.value === "string") {
            // The platform puts the plugin id in front of the local id.
            const hookId = `${pluginId}.${idArg.value}`;
            if (
              HOOK_NAMING_SHAPE.test(hookId) &&
              !allowedHookIds.has(hookId)
            ) {
              context.report({
                node: idArg,
                messageId: "changeHook",
                data: { hookId },
              });
            }
          }
        }
      },
    };
  },
};
